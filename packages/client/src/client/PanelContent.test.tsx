// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { PanelContent } from './PanelContent.js'
import type { InlineFilter, InlineStatus, Item, PanelProject } from './model.js'

// vitest globals are off, so @testing-library/react's auto-cleanup does not
// run; unmount between tests explicitly to keep DOM assertions isolated.
afterEach(cleanup)

const items: Item[] = [
  { id: 'item-1', identifier: 'AMB-1', title: '修复登录 bug', status: 'captured' },
  { id: 'item-2', identifier: 'AMB-2', title: '补充单元测试', status: 'captured' },
  { id: 'item-3', identifier: 'AMB-3', title: '接入 Plane 同步', status: 'planned' },
  { id: 'item-4', identifier: 'AMB-4', title: '发布 v0.1.0', status: 'done' },
]

interface PanelContentProps {
  projectName: string
  projectUrl?: string
  items: Item[]
  failures: string[]
  filter: InlineFilter
  onFilterChange: (filter: InlineFilter) => void
  onItemStatusChange: (itemId: string, status: InlineStatus) => void
}

const renderPanel = (overrides: Partial<PanelContentProps> = {}) => {
  const props: PanelContentProps = {
    projectName: 'Ambient Demo',
    projectUrl: '#',
    items,
    failures: [],
    filter: 'all',
    onFilterChange: vi.fn(),
    onItemStatusChange: vi.fn(),
    ...overrides,
  }
  render(<PanelContent {...props} />)
  return props
}

describe('PanelContent', () => {
  it('renders the project name', () => {
    renderPanel()
    expect(screen.getByText('Ambient Demo')).toBeTruthy()
  })

  it('renders the four status buttons (Backlog/Todo/In Progress/Done) each with a count', () => {
    renderPanel()
    const statusButtons = screen.getAllByRole('tab')
    expect(statusButtons).toHaveLength(4)

    // Fixture counts: 2 captured, 1 planned, 0 in_progress, 1 done.
    const backlog = screen.getByRole('tab', { name: /Backlog/ })
    expect(backlog.textContent).toContain('2')
    const todo = screen.getByRole('tab', { name: /Todo/ })
    expect(todo.textContent).toContain('1')
    const inProgress = screen.getByRole('tab', { name: /In Progress/ })
    expect(inProgress.textContent).toContain('0')
    const done = screen.getByRole('tab', { name: /Done/ })
    expect(done.textContent).toContain('1')
  })

  it('marks the tab matching the filter prop as selected', () => {
    renderPanel({ filter: 'in_progress' })
    expect(screen.getByRole('tab', { name: /In Progress/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: /Backlog/ }).getAttribute('aria-selected')).toBe('false')
  })

  it('renders work items with their identifier and title', () => {
    renderPanel()
    expect(screen.getByRole('article', { name: 'AMB-1 修复登录 bug' })).toBeTruthy()
    expect(screen.getByText('AMB-1')).toBeTruthy()
    expect(screen.getByText('修复登录 bug')).toBeTruthy()
    expect(screen.getByText('AMB-4')).toBeTruthy()
    expect(screen.getByText('发布 v0.1.0')).toBeTruthy()
  })

  it('calls onFilterChange with the clicked status', () => {
    const props = renderPanel()
    fireEvent.click(screen.getByRole('tab', { name: /Done/ }))
    expect(props.onFilterChange).toHaveBeenCalledWith('done')

    fireEvent.click(screen.getByRole('tab', { name: /In Progress/ }))
    expect(props.onFilterChange).toHaveBeenCalledWith('in_progress')
  })

  it('calls onItemStatusChange when a new status is chosen from an item status chip', () => {
    const props = renderPanel()
    // The status menu is hidden until the chip is opened.
    expect(screen.queryByRole('menu')).toBeNull()

    const article = screen.getByRole('article', { name: 'AMB-1 修复登录 bug' })
    fireEvent.click(within(article).getByRole('button', { name: '更改 AMB-1 状态' }))
    expect(screen.getByRole('menu')).toBeTruthy()

    fireEvent.click(screen.getByRole('menuitem', { name: 'Done' }))
    expect(props.onItemStatusChange).toHaveBeenCalledWith('item-1', 'done')
  })

  it('closes the status menu when the open chip is clicked again', () => {
    renderPanel()
    const article = screen.getByRole('article', { name: 'AMB-1 修复登录 bug' })
    const chip = within(article).getByRole('button', { name: '更改 AMB-1 状态' })

    fireEvent.click(chip)
    expect(screen.getByRole('menu')).toBeTruthy()

    fireEvent.click(chip)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('reports a healthy sync when there are no failures', () => {
    renderPanel()
    expect(screen.getByText('同步正常')).toBeTruthy()
  })

  it('reports the number of pending sync batches when failures exist', () => {
    renderPanel({ failures: ['batch-1', 'batch-2'] })
    expect(screen.getByText('2 个待同步')).toBeTruthy()
  })

  it('handles a disabled Plane link without navigating', () => {
    renderPanel({ projectUrl: '#' })
    const link = screen.getByRole('link', { name: /在 Plane 中打开/ })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
  })

  it('supports keyboard navigation and selection in the project listbox', () => {
    const projects: PanelProject[] = [
      { projectContextId: 'project_1', name: 'Alpha', workspaceSlug: 'ws-a', localContext: 'frontend', planeProjectId: 'p1' },
      { projectContextId: 'project_2', name: 'Beta', workspaceSlug: 'ws-b', localContext: 'backend', planeProjectId: 'p2' },
      { projectContextId: 'project_3', name: 'Gamma', workspaceSlug: 'ws-c', localContext: 'docs', planeProjectId: 'p3' },
    ]
    const onProjectSelect = vi.fn()
    render(
      <PanelContent
        projectName="Alpha"
        projects={projects}
        selectedProjectContextId="project_1"
        onProjectSelect={onProjectSelect}
        items={items}
        failures={[]}
        filter="all"
        onFilterChange={vi.fn()}
        onItemStatusChange={vi.fn()}
      />,
    )
    const trigger = screen.getByRole('button', { name: 'Alpha' })

    fireEvent.keyDown(trigger, { key: 'ArrowUp' })
    const alpha = screen.getByRole('option', { name: 'Alpha' })
    fireEvent.pointerDown(alpha)
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.keyDown(alpha, { key: 'ArrowDown' })
    const beta = screen.getByRole('option', { name: 'Beta' })
    fireEvent.keyDown(beta, { key: 'ArrowUp' })
    fireEvent.keyDown(screen.getByRole('option', { name: 'Alpha' }), { key: 'Home' })
    fireEvent.keyDown(screen.getByRole('option', { name: 'Alpha' }), { key: 'End' })
    fireEvent.keyDown(screen.getByRole('option', { name: 'Gamma' }), { key: ' ' })

    expect(onProjectSelect).toHaveBeenCalledWith('project_3')
    expect(screen.queryByRole('listbox')).toBeNull()

    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()

    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.keyDown(screen.getByRole('option', { name: 'Gamma' }), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()

    trigger.focus()
    fireEvent.keyDown(trigger, { key: ' ' })
    fireEvent.keyDown(screen.getByRole('option', { name: 'Gamma' }), { key: 'Tab' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('falls back to the first project when the supplied selection is unavailable', () => {
    const projects: PanelProject[] = [
      { projectContextId: 'project_1', name: 'Alpha', workspaceSlug: 'ws-a', localContext: 'frontend', planeProjectId: 'p1' },
      { projectContextId: 'project_2', name: 'Beta', workspaceSlug: 'ws-b', localContext: 'backend', planeProjectId: 'p2' },
    ]
    render(
      <PanelContent
        projectName="Alpha"
        projects={projects}
        selectedProjectContextId="missing"
        onProjectSelect={vi.fn()}
        items={items}
        failures={[]}
        filter="all"
        onFilterChange={vi.fn()}
        onItemStatusChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeTruthy()
  })

  it('closes an open status menu on outside input and Escape', () => {
    renderPanel()
    const article = screen.getByRole('article', { name: 'AMB-1 修复登录 bug' })
    const chip = within(article).getByRole('button', { name: '更改 AMB-1 状态' })
    fireEvent.click(chip)
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.click(chip)
    fireEvent.keyDown(chip, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
