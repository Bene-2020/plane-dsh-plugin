// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Panel, type PanelInjectFace, type RemoteResult } from './Panel.js'
import { PROJECT_SELECTION_STORAGE_KEY, type PanelProject, type Summary } from './model.js'

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const project = (projectContextId: string, name = `Project ${projectContextId}`): PanelProject => ({
  projectContextId,
  name,
  workspaceSlug: 'demo-workspace',
  localContext: projectContextId,
  planeProjectId: `plane-${projectContextId}`,
})

const summary = (projectContextId: string, title = `Work for ${projectContextId}`): Summary => ({
  context: {
    id: projectContextId,
    canonicalCwd: `/workspace/${projectContextId}`,
    planeProjectId: `plane-${projectContextId}`,
    planeProjectName: `Project ${projectContextId}`,
    planeBaseUrl: 'https://plane.test',
    workspaceSlug: 'demo-workspace',
    autoCaptureEnabled: true,
  },
  items: [{ id: `item-${projectContextId}`, identifier: `${projectContextId}-1`, title, status: 'captured' }],
  projectCounts: { total: 1, byStatus: { captured: 1, planned: 0, in_progress: 0, done: 0 } },
  sources: [],
  failures: [],
})

function ok<T>(value: T): RemoteResult<T> {
  return { ok: true, value }
}

function renderLivePanel(options: {
  projects?: PanelProject[]
  summaries?: Record<string, Summary>
  listBoundProjects?: PanelInjectFace['listBoundProjects']
  summary?: PanelInjectFace['summary']
  setStatus?: PanelInjectFace['setStatus']
} = {}) {
  const projects = options.projects ?? [project('ctx-1')]
  const summaries = options.summaries ?? Object.fromEntries(projects.map((candidate) => [candidate.projectContextId, summary(candidate.projectContextId)]))
  const listBoundProjects = options.listBoundProjects ?? vi.fn(async () => ok(projects))
  const summaryFace = options.summary ?? vi.fn(async (projectContextId: string) => ok(summaries[projectContextId]!))
  const setStatus = options.setStatus ?? vi.fn(async () => ok(undefined))
  const retryBatch = vi.fn(async () => undefined)
  render(<Panel inject={{ listBoundProjects, summary: summaryFace, setStatus, retryBatch }} />)
  fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
  return { projects, summaries, listBoundProjects, summary: summaryFace, setStatus, retryBatch }
}

describe('Panel shell and project resolution', () => {
  it('renders the collapsed floating ball', () => {
    render(<Panel />)
    expect(screen.getByRole('button', { name: 'ambient-project-panel' })).toBeTruthy()
  })

  it('refreshes projects on expand and renders a real empty state without mock items', async () => {
    const listBoundProjects = vi.fn(async () => ok<PanelProject[]>([]))
    render(<Panel inject={{
      listBoundProjects,
      summary: vi.fn(),
      setStatus: vi.fn(),
      retryBatch: vi.fn(),
    }} />)
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))

    expect(listBoundProjects).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('尚未绑定项目')).toBeTruthy()
    expect(screen.queryByText('AMB-1')).toBeNull()
  })

  it('auto-selects the only project, hides the selector, and uses the selected context for summary and link', async () => {
    const only = project('ctx-only', '唯一项目')
    const { summary: summaryFace } = renderLivePanel({ projects: [only], summaries: { 'ctx-only': summary('ctx-only', '唯一项目工作项') } })

    expect(await screen.findByText('唯一项目')).toBeTruthy()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(summaryFace).toHaveBeenCalledWith('ctx-only')
    expect(screen.getByRole('link', { name: /在 Plane 中打开/ }).getAttribute('href')).toBe('https://plane.test/demo-workspace/projects/plane-ctx-only/issues')
  })

  it('uses a deterministic context-id fallback when a persisted project is unavailable', async () => {
    localStorage.setItem(PROJECT_SELECTION_STORAGE_KEY, 'missing')
    const projects = [project('ctx-2'), project('ctx-1')]
    const { summary: summaryFace } = renderLivePanel({ projects })

    await screen.findByText('Work for ctx-1')
    expect(summaryFace).toHaveBeenCalledWith('ctx-1')
    expect(localStorage.getItem(PROJECT_SELECTION_STORAGE_KEY)).toBe('ctx-1')
  })

  it('persists a manual multi-project selection, resets the filter, and sends the stable context id', async () => {
    const projects = [project('ctx-1', 'Alpha'), project('ctx-2', 'Beta')]
    const { summary: summaryFace, setStatus } = renderLivePanel({ projects })
    await screen.findByText('Work for ctx-1')

    fireEvent.click(screen.getByRole('tab', { name: /Backlog/ }))
    fireEvent.click(screen.getByRole('button', { name: /Alpha/ }))
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: 'Beta' }))

    expect(localStorage.getItem(PROJECT_SELECTION_STORAGE_KEY)).toBe('ctx-2')
    await screen.findByText('Work for ctx-2')
    expect(summaryFace).toHaveBeenLastCalledWith('ctx-2')
    expect(screen.getByRole('link', { name: /在 Plane 中打开/ }).getAttribute('href')).toBe('https://plane.test/demo-workspace/projects/plane-ctx-2/issues')
    // The selector resets the internal filter to All; no individual status tab
    // remains selected after switching contexts.
    expect(screen.getByRole('tab', { name: /Backlog/ }).getAttribute('aria-selected')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: /更改 ctx-2-1 状态/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }))
    expect(setStatus).toHaveBeenCalledWith('ctx-2', 'item-ctx-2', 'done')
    expect(screen.getByRole('tab', { name: /Backlog/ }).textContent).toContain('0')
    expect(screen.getByRole('tab', { name: /^Done/ }).textContent).toContain('1')
  })

  it('distinguishes duplicate project names with workspace and local context labels', async () => {
    const projects = [
      { ...project('ctx-1', 'Product Studio'), workspaceSlug: 'team-a', localContext: 'frontend' },
      { ...project('ctx-2', 'Product Studio'), workspaceSlug: 'team-b', localContext: 'backend' },
    ]
    renderLivePanel({ projects })
    await screen.findByText('Work for ctx-1')
    fireEvent.click(screen.getByRole('button', { name: /Product Studio/ }))

    expect(screen.getByRole('option', { name: 'Product Studio · team-a / frontend' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Product Studio · team-b / backend' })).toBeTruthy()
  })

  it('supports keyboard selection and closes the project menu on outside pointer input', async () => {
    const projects = [project('ctx-1', 'Alpha'), project('ctx-2', 'Beta')]
    const { summary: summaryFace } = renderLivePanel({ projects })
    await screen.findByText('Work for ctx-1')
    const trigger = screen.getByRole('button', { name: /Alpha/ })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('option', { name: 'Beta' }), { key: 'Enter' })
    expect(await screen.findByText('Work for ctx-2')).toBeTruthy()
    expect(summaryFace).toHaveBeenLastCalledWith('ctx-2')

    fireEvent.click(screen.getByRole('button', { name: /Beta/ }))
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('does not let an old project list response overwrite a newer expansion', async () => {
    const resolvers: Array<(result: RemoteResult<PanelProject[]>) => void> = []
    const rejecters: Array<(error: unknown) => void> = []
    const listBoundProjects = vi.fn(() => new Promise<RemoteResult<PanelProject[]>>((resolve, reject) => {
      resolvers.push(resolve)
      rejecters.push(reject)
    }))
    render(<Panel inject={{ listBoundProjects, summary: vi.fn(async (id: string) => ok(summary(id))), setStatus: vi.fn(), retryBatch: vi.fn() }} />)
    const ball = screen.getByRole('button', { name: 'ambient-project-panel' })
    fireEvent.click(ball)
    fireEvent.click(screen.getByRole('button', { name: 'close-panel' }))
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(listBoundProjects).toHaveBeenCalledTimes(2)

    rejecters[0]!(new Error('old list failed'))
    await waitFor(() => expect(screen.queryByText('Work for old')).toBeNull())
    resolvers[1]!(ok([project('new')]))
    expect(await screen.findByText('Work for new')).toBeTruthy()
  })

  it('waits for the refreshed project list before refetching a summary', async () => {
    const resolvers: Array<(result: RemoteResult<PanelProject[]>) => void> = []
    const listBoundProjects = vi.fn(() => new Promise<RemoteResult<PanelProject[]>>((resolve) => resolvers.push(resolve)))
    const summaryFace = vi.fn(async (projectContextId: string) => ok(summary(projectContextId)))
    render(<Panel inject={{ listBoundProjects, summary: summaryFace, setStatus: vi.fn(), retryBatch: vi.fn() }} />)

    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    resolvers[0]!(ok([project('ctx-1')]))
    await screen.findByText('Work for ctx-1')
    expect(summaryFace).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'close-panel' }))
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(listBoundProjects).toHaveBeenCalledTimes(2)
    expect(summaryFace).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('同步正常')).toBeNull()

    resolvers[1]!(ok([project('ctx-1')]))
    await waitFor(() => expect(summaryFace).toHaveBeenCalledTimes(2))
  })
})

describe('Panel request isolation', () => {
  it('ignores a stale summary after switching projects', async () => {
    const projects = [project('ctx-1', 'Alpha'), project('ctx-2', 'Beta')]
    const resolvers: Record<string, Array<(result: RemoteResult<Summary>) => void>> = {}
    const rejecters: Record<string, Array<(error: unknown) => void>> = {}
    const summaryFace = vi.fn((projectContextId: string) => new Promise<RemoteResult<Summary>>((resolve, reject) => {
      ;(resolvers[projectContextId] ??= []).push(resolve)
      ;(rejecters[projectContextId] ??= []).push(reject)
    }))
    localStorage.setItem(PROJECT_SELECTION_STORAGE_KEY, 'ctx-1')
    renderLivePanel({ projects, summary: summaryFace })
    await screen.findByRole('button', { name: /Alpha/ })
    fireEvent.click(screen.getByRole('button', { name: /Alpha/ }))
    fireEvent.click(screen.getByRole('option', { name: 'Beta' }))
    expect(summaryFace).toHaveBeenCalledWith('ctx-2')

    rejecters['ctx-1']![0]!(new Error('stale old summary failed'))
    await waitFor(() => expect(screen.queryByText('stale old work')).toBeNull())
    resolvers['ctx-2']![0]!(ok(summary('ctx-2', 'current new work')))
    expect(await screen.findByText('current new work')).toBeTruthy()
    expect(screen.queryByText('stale old work')).toBeNull()
  })

  it('does not apply a failed old status mutation after switching projects', async () => {
    const projects = [project('ctx-1', 'Alpha'), project('ctx-2', 'Beta')]
    let rejectStatus: ((result: RemoteResult<unknown>) => void) | undefined
    const setStatus = vi.fn(() => new Promise<RemoteResult<unknown>>((resolve) => { rejectStatus = resolve }))
    const { setStatus: statusFace } = renderLivePanel({ projects, setStatus })
    await screen.findByText('Work for ctx-1')
    fireEvent.click(screen.getByRole('button', { name: /更改 ctx-1-1 状态/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }))
    expect(statusFace).toHaveBeenCalledWith('ctx-1', 'item-ctx-1', 'done')

    fireEvent.click(screen.getByRole('button', { name: /Alpha/ }))
    fireEvent.click(screen.getByRole('option', { name: /Beta/ }))
    expect(await screen.findByText('Work for ctx-2')).toBeTruthy()
    rejectStatus!({ ok: false, error: new Error('old project failed') })
    await waitFor(() => expect(screen.getByText('Work for ctx-2')).toBeTruthy())
    expect(screen.queryByText('old project failed')).toBeNull()
  })

  it('only lets the latest overlapping mutation for an item roll back', async () => {
    const pending: Array<(result: RemoteResult<unknown>) => void> = []
    const setStatus = vi.fn(() => new Promise<RemoteResult<unknown>>((resolve) => pending.push(resolve)))
    const { setStatus: statusFace } = renderLivePanel({ setStatus })
    await screen.findByText('Work for ctx-1')

    const chooseStatus = (label: string) => {
      fireEvent.click(screen.getByRole('button', { name: /更改 ctx-1-1 状态/ }))
      fireEvent.click(screen.getByRole('menuitem', { name: label }))
    }
    chooseStatus('Done')
    chooseStatus('Todo')
    expect(statusFace).toHaveBeenCalledTimes(2)

    pending[1]!(ok(undefined))
    pending[0]!({ ok: false, error: new Error('first mutation failed late') })
    await waitFor(() => expect(screen.getByRole('button', { name: /更改 ctx-1-1 状态/ }).textContent).toContain('Todo'))
    expect(screen.getByRole('tab', { name: /Backlog/ }).textContent).toContain('0')
    expect(screen.getByRole('tab', { name: /Todo/ }).textContent).toContain('1')
    expect(screen.getByRole('tab', { name: /^Done/ }).textContent).toContain('0')
  })

  it('keeps unavailable project counts unavailable while updating the visible item', async () => {
    const { setStatus: statusFace } = renderLivePanel({
      summaries: { 'ctx-1': { ...summary('ctx-1'), projectCounts: null } },
    })
    await screen.findByText('Work for ctx-1')
    fireEvent.click(screen.getByRole('button', { name: /更改 ctx-1-1 状态/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }))

    expect(statusFace).toHaveBeenCalledWith('ctx-1', 'item-ctx-1', 'done')
    expect(screen.getByRole('button', { name: /更改 ctx-1-1 状态/ }).textContent).toContain('Done')
    expect(screen.getByRole('tab', { name: /Backlog/ }).textContent).toContain('0')
    expect(screen.getByRole('tab', { name: /^Done/ }).textContent).toContain('1')
  })

  it('renders a project-list error when the list returns a failure envelope', async () => {
    render(<Panel inject={{
      listBoundProjects: vi.fn(async () => ({ ok: false as const, error: 'list unavailable' })),
      summary: vi.fn(),
      setStatus: vi.fn(),
      retryBatch: vi.fn(),
    }} />)
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(await screen.findByText('项目列表暂不可用')).toBeTruthy()
    expect(screen.getByText('list unavailable')).toBeTruthy()
  })

  it('keeps the shell mounted for rejected and synchronously-throwing project list calls', async () => {
    const listBoundProjects = vi.fn()
      .mockRejectedValueOnce(new Error('list rejected'))
      .mockImplementationOnce(() => { throw { reason: 'list threw' } })
    const inject: PanelInjectFace = {
      listBoundProjects,
      summary: vi.fn(),
      setStatus: vi.fn(),
      retryBatch: vi.fn(),
    }
    render(<Panel inject={inject} />)
    const ball = screen.getByRole('button', { name: 'ambient-project-panel' })
    fireEvent.click(ball)
    expect(await screen.findByText('list rejected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'close-panel' }))
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(await screen.findByText('请稍后重试。')).toBeTruthy()
  })

  it('renders summary failures, context mismatches, and synchronous summary errors as empty project states', async () => {
    const only = project('ctx-only', 'Only')
    const summaryFace = vi.fn()
      .mockResolvedValueOnce({ ok: false as const, error: 'summary unavailable' })
      .mockResolvedValueOnce(ok(summary('other', 'wrong project')))
      .mockImplementationOnce(() => { throw new Error('summary threw') })
    const inject: PanelInjectFace = {
      listBoundProjects: vi.fn(async () => ok([only])),
      summary: summaryFace,
      setStatus: vi.fn(),
      retryBatch: vi.fn(),
    }
    render(<Panel inject={inject} />)
    const ball = screen.getByRole('button', { name: 'ambient-project-panel' })
    fireEvent.click(ball)
    expect(await screen.findByText('summary unavailable')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'close-panel' }))
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(await screen.findByText('项目上下文响应不匹配。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'close-panel' }))
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(await screen.findByText('summary threw')).toBeTruthy()
  })

  it('rolls back same-project status failures from envelopes, rejections, and synchronous throws', async () => {
    const only = project('ctx-only', 'Only')
    const setStatus = vi.fn()
      .mockResolvedValueOnce({ ok: false as const, error: 'status failed' })
      .mockRejectedValueOnce(new Error('status rejected'))
      .mockImplementationOnce(() => { throw new Error('status threw') })
    const inject: PanelInjectFace = {
      listBoundProjects: vi.fn(async () => ok([only])),
      summary: vi.fn(async () => ok(summary('ctx-only'))),
      setStatus,
      retryBatch: vi.fn(),
    }
    render(<Panel inject={inject} />)
    const ball = screen.getByRole('button', { name: 'ambient-project-panel' })
    fireEvent.click(ball)
    await screen.findByText('Work for ctx-only')
    const chooseDone = () => {
      fireEvent.click(screen.getByRole('button', { name: /更改 ctx-only-1 状态/ }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }))
    }
    const expectCapturedCounts = async () => {
      await waitFor(() => expect(screen.getByRole('button', { name: /更改 ctx-only-1 状态/ }).textContent).toContain('Captured'))
      expect(screen.getByRole('tab', { name: /Backlog/ }).textContent).toContain('1')
      expect(screen.getByRole('tab', { name: /^Done/ }).textContent).toContain('0')
    }
    chooseDone()
    await expectCapturedCounts()
    chooseDone()
    await expectCapturedCounts()
    chooseDone()
    await expectCapturedCounts()
  })
})

describe('Panel shell interaction', () => {
  it('expands and collapses with the close control', () => {
    render(<Panel />)
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(screen.getByTestId('ambient-panel-shell')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'close-panel' }))
    expect(screen.queryByTestId('ambient-panel-shell')).toBeNull()
  })

  it('docks to the nearest edge after a drag and consumes the release click', () => {
    render(<Panel />)
    const ball = screen.getByRole('button', { name: 'ambient-project-panel' })
    fireEvent.pointerMove(window, { clientX: 1, clientY: 1 })
    fireEvent.pointerUp(window, { clientX: 1, clientY: 1 })
    fireEvent.pointerDown(ball, { clientX: 100, clientY: 100 })
    fireEvent.pointerMove(window, { clientX: 101, clientY: 101 })
    fireEvent.pointerMove(window, { clientX: 10, clientY: 400 })
    fireEvent.pointerUp(window, { clientX: 10, clientY: 400 })
    expect(screen.getByRole('button', { name: 'ambient-project-panel' }).getAttribute('data-docked')).toBe('left')
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(screen.queryByTestId('ambient-panel-shell')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'ambient-project-panel' }))
    expect(screen.getByTestId('ambient-panel-shell')).toBeTruthy()
  })

  it('uses the document viewport fallback when window dimensions are zero', () => {
    const originalWidth = window.innerWidth
    const originalHeight = window.innerHeight
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 0 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 0 })
    try {
      render(<Panel />)
      const ball = screen.getByRole('button', { name: 'ambient-project-panel' })
      fireEvent.pointerDown(ball, { clientX: 1, clientY: 1 })
      fireEvent.pointerUp(window, { clientX: 1, clientY: 1 })
      fireEvent.click(ball)
      expect(screen.getByTestId('ambient-panel-shell')).toBeTruthy()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight })
    }
  })
})
