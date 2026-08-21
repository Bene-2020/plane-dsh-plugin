// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  INLINE_ITEM_LIMIT,
  PROJECT_SELECTION_STORAGE_KEY,
  STATUS_OPTIONS,
  filterVisibleItems,
  getStatusCounts,
  isInlineStatus,
  listSummary,
  moveProjectCount,
  projectDisplayName,
  projectPlaneUrl,
  readStoredProjectContextId,
  resolveSelectedProjectContextId,
  selectRelevantItems,
  sortPanelProjects,
  storeProjectContextId,
  updateItemStatus,
  type InlineStatus,
  type Item,
  type PanelProject,
  type ProjectCounts,
  type Source,
} from './model.js'

const makeItem = (overrides: Partial<Item> & { id: string; identifier: string; title: string }): Item => ({
  status: undefined,
  updatedAt: undefined,
  ...overrides,
})

const item = (id: string, status: InlineStatus, updatedAt?: string, archived = false): Item => ({
  id,
  identifier: `AMB-${id}`,
  title: `title-${id}`,
  status,
  updatedAt,
  archived,
})

const baseSource = (eventId: string): Source => ({
  eventId,
  eventType: 'task',
  summary: 's',
  sourceExcerpt: 'x',
  sessionId: 's1',
  turnId: 't1',
  planeItemId: undefined,
  createdAt: '2024-01-01T00:00:00Z',
  projectedAt: undefined,
})

beforeEach(() => localStorage.clear())

describe('STATUS_OPTIONS', () => {
  it('has exactly the four inline statuses with value/label/cardLabel/tone', () => {
    expect(STATUS_OPTIONS).toHaveLength(4)
    expect(STATUS_OPTIONS.map((option) => option.value)).toEqual(['captured', 'planned', 'in_progress', 'done'])
    expect(STATUS_OPTIONS.map((option) => option.label)).toEqual(['Backlog', 'Todo', 'In Progress', 'Done'])
    expect(STATUS_OPTIONS.map((option) => option.cardLabel)).toEqual(['Captured', 'Todo', 'In Progress', 'Done'])
    expect(STATUS_OPTIONS.map((option) => option.tone)).toEqual(['captured', 'planned', 'in-progress', 'done'])
    for (const option of STATUS_OPTIONS) {
      expect(typeof option.value).toBe('string')
      expect(typeof option.label).toBe('string')
      expect(typeof option.cardLabel).toBe('string')
      expect(typeof option.tone).toBe('string')
    }
  })
})

describe('INLINE_ITEM_LIMIT', () => {
  it('caps the inline list at five work items', () => {
    expect(INLINE_ITEM_LIMIT).toBe(5)
  })
})

describe('project selection model', () => {
  const projects: PanelProject[] = [
    { projectContextId: 'project_2', name: 'Product Studio', workspaceSlug: 'ws-b', localContext: 'backend', planeProjectId: 'p2' },
    { projectContextId: 'project_1', name: 'Alpha', workspaceSlug: 'ws-a', localContext: 'frontend', planeProjectId: 'p1' },
  ]

  it('sorts by stable projectContextId and resolves persisted/current/fallback choices', () => {
    expect(sortPanelProjects(projects).map((project) => project.projectContextId)).toEqual(['project_1', 'project_2'])
    expect(resolveSelectedProjectContextId(projects, 'project_2', 'project_1')).toBe('project_2')
    expect(resolveSelectedProjectContextId(projects, 'missing', 'project_1')).toBe('project_1')
    expect(resolveSelectedProjectContextId(projects, 'missing', 'also-missing')).toBe('project_1')
    expect(resolveSelectedProjectContextId([], 'missing', 'project_1')).toBeNull()
  })

  it('adds workspace/local suffixes only for duplicate names and disambiguates identical suffixes', () => {
    const duplicateProjects = [
      projects[0]!,
      { ...projects[0]!, projectContextId: 'project_3' },
    ]
    expect(projectDisplayName(projects[0]!, projects)).toBe('Product Studio')
    expect(projectDisplayName(duplicateProjects[0]!, duplicateProjects)).toBe('Product Studio · ws-b / backend (project_2)')
    const unnamedContext = { ...projects[0]!, name: 'Same', workspaceSlug: '', localContext: '' }
    expect(projectDisplayName(unnamedContext, [unnamedContext, { ...unnamedContext, projectContextId: 'project_4' }])).toBe('Same · project_2')
  })

  it('reads/writes the persisted project id and builds the project link from context data', () => {
    expect(readStoredProjectContextId()).toBeNull()
    storeProjectContextId('project_2')
    expect(localStorage.getItem(PROJECT_SELECTION_STORAGE_KEY)).toBe('project_2')
    expect(readStoredProjectContextId()).toBe('project_2')
    expect(projectPlaneUrl({
      id: 'project_2',
      canonicalCwd: '/work',
      planeBaseUrl: 'https://api.plane.so',
      workspaceSlug: 'workspace name',
      planeProjectId: 'project/id',
      autoCaptureEnabled: true,
    })).toBe('https://app.plane.so/workspace%20name/projects/project%2Fid/issues')
    expect(projectPlaneUrl({ id: 'ctx', canonicalCwd: '/work', planeProjectId: 'p', autoCaptureEnabled: true })).toBe('#')
  })

  it('preserves non-Cloud hosts while replacing the route and clearing URL state', () => {
    expect(projectPlaneUrl({
      id: 'project_3',
      canonicalCwd: '/work',
      planeBaseUrl: 'https://plane.example/base?token=redacted#old',
      workspaceSlug: 'team space',
      planeProjectId: 'project/id',
      autoCaptureEnabled: true,
    })).toBe('https://plane.example/team%20space/projects/project%2Fid/issues')
  })

  it('keeps selection usable when the host rejects localStorage reads or writes', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('locked') })
    expect(readStoredProjectContextId()).toBeNull()
    getItem.mockRestore()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('locked') })
    expect(() => storeProjectContextId('project_1')).not.toThrow()
    setItem.mockRestore()
  })
})

describe('isInlineStatus', () => {
  it('accepts exactly the four inline status values', () => {
    for (const status of ['captured', 'planned', 'in_progress', 'done'] as const) {
      expect(isInlineStatus(status)).toBe(true)
    }
  })

  it('rejects filters and unknown values', () => {
    expect(isInlineStatus('all')).toBe(false)
    expect(isInlineStatus('backlog')).toBe(false)
    expect(isInlineStatus('')).toBe(false)
    expect(isInlineStatus(undefined)).toBe(false)
  })
})

describe('selectRelevantItems', () => {
  it('caps at INLINE_ITEM_LIMIT and sorts by recency within a filter', () => {
    const items = Array.from({ length: 7 }, (_, index) => item(`i${index}`, 'in_progress', `2024-01-0${index + 1}T00:00:00Z`))
    const selected = selectRelevantItems(items, [], 'in_progress')
    expect(selected).toHaveLength(INLINE_ITEM_LIMIT)
    expect(selected.every((candidate) => candidate.status === 'in_progress')).toBe(true)
    // Newest first: 01-07, 01-06, 01-05, 01-04, 01-03.
    expect(selected.map((candidate) => candidate.id)).toEqual(['i6', 'i5', 'i4', 'i3', 'i2'])
  })

  it('returns only items matching the requested filter', () => {
    const items = [
      item('a', 'captured', '2024-01-02T00:00:00Z'),
      item('b', 'in_progress', '2024-01-03T00:00:00Z'),
      item('c', 'done', '2024-01-01T00:00:00Z'),
      item('d', 'in_progress', '2024-01-04T00:00:00Z'),
    ]
    const selected = selectRelevantItems(items, [], 'in_progress')
    expect(selected.map((candidate) => candidate.id)).toEqual(['d', 'b'])
  })

  it('drops archived items and items without an inline status', () => {
    const items = [
      item('a', 'in_progress', '2024-01-03T00:00:00Z'),
      item('b', 'in_progress', '2024-01-02T00:00:00Z', true), // archived, would sort first
      makeItem({ id: 'c', identifier: 'AMB-c', title: 'title-c', status: 'mystery', updatedAt: '2024-01-01T00:00:00Z' }),
    ]
    const selected = selectRelevantItems(items, [], 'in_progress')
    expect(selected.map((candidate) => candidate.id)).toEqual(['a'])
  })

  it('prefers unfinished statuses before done and sorts each group by recency for the all filter', () => {
    const items = [
      item('done1', 'done', '2024-01-05T00:00:00Z'),
      item('done2', 'done', '2024-01-04T00:00:00Z'),
      item('cap1', 'captured', '2024-01-02T00:00:00Z'),
      item('plan1', 'planned', '2024-01-03T00:00:00Z'),
    ]
    const selected = selectRelevantItems(items)
    expect(selected.length).toBeLessThanOrEqual(INLINE_ITEM_LIMIT)
    expect(selected.map((candidate) => candidate.id)).toEqual(['plan1', 'cap1', 'done1', 'done2'])
  })

  it('caps the all filter at five when more than five unfinished items qualify', () => {
    const items = Array.from({ length: 6 }, (_, index) => item(`u${index}`, 'captured', `2024-01-0${index + 1}T00:00:00Z`))
    const selected = selectRelevantItems(items)
    expect(selected).toHaveLength(INLINE_ITEM_LIMIT)
  })

  it('returns done items newest-first when nothing is unfinished', () => {
    const items = Array.from({ length: 6 }, (_, index) => item(`d${index}`, 'done', `2024-01-0${index + 1}T00:00:00Z`))
    const selected = selectRelevantItems(items)
    expect(selected).toHaveLength(INLINE_ITEM_LIMIT)
    expect(selected.map((candidate) => candidate.id)).toEqual(['d5', 'd4', 'd3', 'd2', 'd1'])
  })

  it('uses the latest source projection as the recency signal', () => {
    const items = [
      item('a', 'captured', '2024-01-01T00:00:00Z'),
      item('b', 'captured', '2024-06-01T00:00:00Z'),
      makeItem({ id: 'c', identifier: 'AMB-c', title: 'title-c', status: 'captured' }), // no updatedAt
    ]
    const sources: Source[] = [
      {
        eventId: 'e1',
        eventType: 'task',
        summary: 's',
        sourceExcerpt: 'x',
        sessionId: 's1',
        turnId: 't1',
        planeItemId: 'c',
        createdAt: '2024-01-01T00:00:00Z',
        projectedAt: '2025-01-01T00:00:00Z',
      },
    ]
    const selected = selectRelevantItems(items, sources, 'captured')
    expect(selected.map((candidate) => candidate.id)).toEqual(['c', 'b', 'a'])
  })

  it('skips sources without a plane item link or projection timestamp', () => {
    const items = [
      item('a', 'captured', '2024-01-01T00:00:00Z'),
      item('b', 'captured', '2024-02-01T00:00:00Z'),
    ]
    const sources: Source[] = [
      // No plane item id: cannot be projected onto an item, skipped.
      { ...baseSource('e1'), planeItemId: null, projectedAt: '2025-01-01T00:00:00Z' },
      // No projection timestamp: never updated the item, skipped.
      { ...baseSource('e2'), planeItemId: 'a', projectedAt: null },
    ]
    const selected = selectRelevantItems(items, sources, 'captured')
    // Recency falls back to updatedAt: b newest first.
    expect(selected.map((candidate) => candidate.id)).toEqual(['b', 'a'])
  })

  it('promotes the newest done item when four or more unfinished items already fill the list', () => {
    const unfinished = Array.from({ length: 5 }, (_, index) => item(`u${index}`, 'captured', `2024-01-0${index + 1}T00:00:00Z`))
    const doneItem = item('d0', 'done', '2024-02-01T00:00:00Z')
    const selected = selectRelevantItems([...unfinished, doneItem])
    expect(selected).toHaveLength(INLINE_ITEM_LIMIT)
    // Even though five unfinished items qualify, the cap keeps room for one done.
    expect(selected[selected.length - 1]?.id).toBe('d0')
  })

  it('returns an empty list when there are no items', () => {
    expect(selectRelevantItems([], [], 'all')).toEqual([])
    expect(selectRelevantItems([], [], 'done')).toEqual([])
  })
})

describe('filterVisibleItems', () => {
  const items: Item[] = [
    makeItem({ id: '1', identifier: 'AMB-1', title: 'a', status: 'captured' }),
    makeItem({ id: '2', identifier: 'AMB-2', title: 'b', status: 'in_progress' }),
    makeItem({ id: '3', identifier: 'AMB-3', title: 'c', status: 'done' }),
  ]

  it('returns everything for the all filter', () => {
    expect(filterVisibleItems(items, 'all')).toEqual(items)
  })

  it('keeps only items whose status matches the filter, preserving order', () => {
    expect(filterVisibleItems(items, 'in_progress').map((candidate) => candidate.id)).toEqual(['2'])
    expect(filterVisibleItems(items, 'done').map((candidate) => candidate.id)).toEqual(['3'])
  })

  it('returns an empty list when nothing matches', () => {
    expect(filterVisibleItems(items, 'planned')).toEqual([])
  })
})

describe('getStatusCounts', () => {
  it('counts three items by the four inline statuses', () => {
    const items: Item[] = [
      makeItem({ id: '1', identifier: 'AMB-1', title: 'a', status: 'captured' }),
      makeItem({ id: '2', identifier: 'AMB-2', title: 'b', status: 'planned' }),
      makeItem({ id: '3', identifier: 'AMB-3', title: 'c', status: 'done' }),
    ]
    expect(getStatusCounts(items)).toEqual({ captured: 1, planned: 1, in_progress: 0, done: 1 })
  })

  it('returns all-zero counts for an empty list and ignores unknown statuses', () => {
    expect(getStatusCounts([])).toEqual({ captured: 0, planned: 0, in_progress: 0, done: 0 })
    const items: Item[] = [
      makeItem({ id: '1', identifier: 'AMB-1', title: 'a', status: 'mystery' }),
      makeItem({ id: '2', identifier: 'AMB-2', title: 'b' }),
    ]
    expect(getStatusCounts(items)).toEqual({ captured: 0, planned: 0, in_progress: 0, done: 0 })
  })
})

describe('updateItemStatus', () => {
  it('changes exactly one item and leaves the rest untouched', () => {
    const before: Item[] = [
      makeItem({ id: '1', identifier: 'AMB-1', title: 'a', status: 'captured' }),
      makeItem({ id: '2', identifier: 'AMB-2', title: 'b', status: 'planned' }),
    ]
    const after = updateItemStatus(before, '2', 'done')
    expect(after).not.toBe(before)
    expect(after[0]).toBe(before[0]) // untouched item keeps identity
    expect(after[1].status).toBe('done')
    expect(before[1].status).toBe('planned') // input array is not mutated
  })

  it('is a no-op for an unknown item id', () => {
    const items: Item[] = [makeItem({ id: '1', identifier: 'AMB-1', title: 'a', status: 'captured' })]
    expect(updateItemStatus(items, 'nope', 'done')).toEqual(items)
  })
})

describe('moveProjectCount', () => {
  const counts: ProjectCounts = {
    total: 10,
    byStatus: { captured: 4, planned: 2, in_progress: 1, done: 3 },
  }

  it('decrements the previous status, increments the next, keeps the total', () => {
    expect(moveProjectCount(counts, 'planned', 'done')).toEqual({
      total: 10,
      byStatus: { captured: 4, planned: 1, in_progress: 1, done: 4 },
    })
  })

  it('does not mutate the input counts', () => {
    const snapshot = JSON.stringify(counts)
    moveProjectCount(counts, 'captured', 'in_progress')
    expect(JSON.stringify(counts)).toBe(snapshot)
  })

  it('keeps counts unchanged when a mutation selects the current status', () => {
    expect(moveProjectCount(counts, 'planned', 'planned')).toEqual(counts)
  })
})

describe('listSummary', () => {
  const counts: ProjectCounts = {
    total: 10,
    byStatus: { captured: 4, planned: 2, in_progress: 1, done: 3 },
  }

  it('summarizes the all filter with the project total', () => {
    expect(listSummary('all', 3, counts)).toEqual({ title: '相关工作项', detail: '显示 3 / 项目共 10' })
  })

  it('summarizes a specific filter with its status label and count', () => {
    expect(listSummary('done', 2, counts)).toEqual({ title: 'Done 相关工作项', detail: '显示 2 / 该状态共 3' })
    expect(listSummary('planned', 0, counts)).toEqual({ title: 'Todo 相关工作项', detail: '显示 0 / 该状态共 2' })
  })

  it('falls back to an unavailable-counts note when the project counts are null', () => {
    expect(listSummary('all', 1, null)).toEqual({ title: '相关工作项', detail: '显示 1 / 项目计数暂不可用' })
    expect(listSummary('in_progress', 4, null)).toEqual({ title: 'In Progress 相关工作项', detail: '显示 4 / 项目计数暂不可用' })
  })
})
