/**
 * Pure panel model (P3b): the status taxonomy, selection/summary helpers and
 * status-mutation helpers ported verbatim from see-my-work
 * apps/panel/src/main.tsx so the DSH panel can be driven by plain props.
 * INTERNAL to this package: nothing here is re-exported from the /client
 * entry; only the panel components use it.
 */

export type InlineStatus = 'captured' | 'planned' | 'in_progress' | 'done'
export type InlineFilter = 'all' | InlineStatus

/** Cap for the inline work-item list (matches the panel contract). */
export const INLINE_ITEM_LIMIT = 5

export interface StatusOption {
  value: InlineStatus
  label: string
  cardLabel: string
  tone: string
}

export const STATUS_OPTIONS = [
  { value: 'captured', label: 'Backlog', cardLabel: 'Captured', tone: 'captured' },
  { value: 'planned', label: 'Todo', cardLabel: 'Todo', tone: 'planned' },
  { value: 'in_progress', label: 'In Progress', cardLabel: 'In Progress', tone: 'in-progress' },
  { value: 'done', label: 'Done', cardLabel: 'Done', tone: 'done' },
] as const satisfies ReadonlyArray<StatusOption>

export interface Item {
  id: string
  identifier: string
  title: string
  description?: string
  kind?: string
  status?: string
  dueDate?: string | null
  url?: string
  isSystemCreated?: boolean
  archived?: boolean
  updatedAt?: string
}

export interface Context {
  id: string
  canonicalCwd: string
  planeProjectName?: string
  planeProjectId: string
  planeBaseUrl?: string
  workspaceSlug?: string
  autoCaptureEnabled: boolean
}

/** A bound project context as returned by the overlay's live remote. */
export interface PanelProject {
  projectContextId: string
  name: string
  workspaceSlug: string
  localContext: string
  planeProjectId: string
}

export interface Source {
  eventId: string
  eventType: string
  summary: string
  sourceExcerpt: string
  sessionId: string
  turnId: string
  planeItemId?: string | null
  createdAt: string
  projectedAt?: string | null
}

export interface ProjectCounts {
  total: number
  byStatus: Record<InlineStatus, number>
}

export interface Summary {
  context: Context
  items: Item[]
  projectCounts: ProjectCounts | null
  sources: Source[]
  failures: Array<{ batch_id: string; status: string; attempts: number; last_error?: string | null }>
}

export const PROJECT_SELECTION_STORAGE_KEY = 'ambient-project-panel:selected-project-context:v1'

function normalizedProjectName(name: string): string {
  return name.normalize('NFKC').trim().toLocaleLowerCase()
}

/** Keep menu order and the invalid-selection fallback deterministic. */
export function sortPanelProjects(projects: PanelProject[]): PanelProject[] {
  return [...projects].sort((left, right) => left.projectContextId.localeCompare(right.projectContextId))
}

/**
 * Resolve a selection without using display names. A valid persisted choice
 * wins, then the current in-memory choice, then the lowest stable context id.
 */
export function resolveSelectedProjectContextId(
  projects: PanelProject[],
  storedProjectContextId: string | null,
  currentProjectContextId: string | null,
): string | null {
  const sorted = sortPanelProjects(projects)
  const validIds = new Set(sorted.map((project) => project.projectContextId))
  if (storedProjectContextId && validIds.has(storedProjectContextId)) return storedProjectContextId
  if (currentProjectContextId && validIds.has(currentProjectContextId)) return currentProjectContextId
  return sorted[0]?.projectContextId ?? null
}

/**
 * Duplicate Plane names are not unique enough for a global selector. Add the
 * workspace and local context only when needed, and use the stable context id
 * as a final tie breaker if those labels still collide.
 */
export function projectDisplayName(project: PanelProject, projects: PanelProject[]): string {
  const duplicateName = projects.filter((candidate) => normalizedProjectName(candidate.name) === normalizedProjectName(project.name)).length > 1
  if (!duplicateName) return project.name
  const suffix = [project.workspaceSlug, project.localContext].filter(Boolean).join(' / ') || project.projectContextId
  const sameSuffix = projects.filter((candidate) =>
    normalizedProjectName(candidate.name) === normalizedProjectName(project.name)
    && [candidate.workspaceSlug, candidate.localContext].filter(Boolean).join(' / ') === suffix,
  ).length > 1
  return `${project.name} · ${suffix}${sameSuffix ? ` (${project.projectContextId})` : ''}`
}

export function readStoredProjectContextId(): string | null {
  try {
    return globalThis.localStorage?.getItem(PROJECT_SELECTION_STORAGE_KEY) || null
  } catch {
    return null
  }
}

export function storeProjectContextId(projectContextId: string): void {
  try {
    globalThis.localStorage?.setItem(PROJECT_SELECTION_STORAGE_KEY, projectContextId)
  } catch {
    // Private browsing and locked-down hosts may reject localStorage. The
    // in-memory selection still works for the current panel lifetime.
  }
}

export function projectPlaneUrl(context: Context): string {
  if (!context.planeBaseUrl || !context.workspaceSlug) return '#'
  const url = new URL(context.planeBaseUrl)
  if (url.hostname === 'api.plane.so') url.hostname = 'app.plane.so'
  url.pathname = `/${encodeURIComponent(context.workspaceSlug)}/projects/${encodeURIComponent(context.planeProjectId)}/issues`
  url.search = ''
  url.hash = ''
  return url.toString()
}

export function isInlineStatus(value: string | undefined): value is InlineStatus {
  return STATUS_OPTIONS.some((option) => option.value === value)
}

/**
 * Select the work items the inline card shows: drop archived/non-inline
 * items, prefer unfinished over done for the "all" filter, and always sort by
 * recency (latest source projection wins over updatedAt) capped at
 * INLINE_ITEM_LIMIT.
 */
export function selectRelevantItems(items: Item[], sources: Source[] = [], filter: InlineFilter = 'all'): Item[] {
  const latestProjectionByItem = new Map<string, number>()
  for (const source of sources) {
    if (!source.planeItemId || !source.projectedAt) continue
    const projectedAt = Date.parse(source.projectedAt)
    latestProjectionByItem.set(source.planeItemId, Math.max(latestProjectionByItem.get(source.planeItemId) ?? 0, projectedAt))
  }
  const lastModifiedAt = (item: Item) => Math.max(Date.parse(item.updatedAt ?? '') || 0, latestProjectionByItem.get(item.id) ?? 0)
  const byRecent = (left: Item, right: Item) => lastModifiedAt(right) - lastModifiedAt(left)
  const eligibleItems = items.filter((item) => !item.archived && isInlineStatus(item.status))

  if (filter !== 'all') return eligibleItems.filter((item) => item.status === filter).sort(byRecent).slice(0, INLINE_ITEM_LIMIT)

  const unfinishedGroups = (['in_progress', 'planned', 'captured'] as const).map((status) => eligibleItems.filter((item) => item.status === status).sort(byRecent))
  const unfinishedCount = unfinishedGroups.reduce((count, group) => count + group.length, 0)
  const done = eligibleItems.filter((item) => item.status === 'done').sort(byRecent)
  const unfinishedLimit = unfinishedCount < 4 ? unfinishedCount : done.length ? 4 : INLINE_ITEM_LIMIT
  const firstFromEachState = unfinishedGroups.flatMap((group) => group.slice(0, 1))
  const remainingUnfinished = unfinishedGroups.flatMap((group) => group.slice(1))
  const selectedUnfinished = [...firstFromEachState, ...remainingUnfinished.slice(0, unfinishedLimit - firstFromEachState.length)]
  const selectedDone = unfinishedCount >= 4 ? done.slice(0, 1) : done
  return [...selectedUnfinished, ...selectedDone].slice(0, INLINE_ITEM_LIMIT)
}

export function filterVisibleItems(items: Item[], filter: InlineFilter): Item[] {
  return filter === 'all' ? items : items.filter((item) => item.status === filter)
}

export function getStatusCounts(items: Item[]): Record<InlineStatus, number> {
  return STATUS_OPTIONS.reduce((counts, option) => {
    counts[option.value] = items.filter((item) => item.status === option.value).length
    return counts
  }, {} as Record<InlineStatus, number>)
}

export function moveProjectCount(counts: ProjectCounts, previousStatus: InlineStatus, nextStatus: InlineStatus): ProjectCounts {
  if (previousStatus === nextStatus) return { total: counts.total, byStatus: { ...counts.byStatus } }
  return { total: counts.total, byStatus: { ...counts.byStatus, [previousStatus]: counts.byStatus[previousStatus] - 1, [nextStatus]: counts.byStatus[nextStatus] + 1 } }
}

export function listSummary(filter: InlineFilter, visibleCount: number, counts: ProjectCounts | null): { title: string; detail: string } {
  const title = filter === 'all' ? '相关工作项' : `${STATUS_OPTIONS.find((option) => option.value === filter)?.label} 相关工作项`
  if (!counts) return { title, detail: `显示 ${visibleCount} / 项目计数暂不可用` }
  return { title, detail: `显示 ${visibleCount} / ${filter === 'all' ? `项目共 ${counts.total}` : `该状态共 ${counts.byStatus[filter]}`}` }
}

export function updateItemStatus(items: Item[], itemId: string, status: InlineStatus): Item[] {
  return items.map((item) => item.id === itemId ? { ...item, status } : item)
}
