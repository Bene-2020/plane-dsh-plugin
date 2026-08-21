import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import styles from './Panel.module.css'
import { computeDockedEdge, resolveShellPlacement, snapBallPosition, type DockEdge } from './dock.js'
import { PanelContent } from './PanelContent.js'
import {
  projectDisplayName,
  projectPlaneUrl,
  readStoredProjectContextId,
  resolveSelectedProjectContextId,
  sortPanelProjects,
  storeProjectContextId,
  updateItemStatus,
  moveProjectCount,
  isInlineStatus,
  type InlineFilter,
  type InlineStatus,
  type PanelProject,
  type ProjectCounts,
  type Source,
  type Summary,
} from './model.js'

/** One live-RPC call result as the panel consumes it. */
export type RemoteResult<T> = { ok: true; value: T } | { ok: false; error: unknown }

/**
 * Live remote face for the global overlay. Every operation carries the
 * projectContextId at the boundary so an item or batch cannot accidentally be
 * written through whichever project happens to be selected elsewhere.
 */
export interface PanelInjectFace {
  listBoundProjects: () => Promise<RemoteResult<PanelProject[]>>
  summary: (projectContextId: string) => Promise<RemoteResult<Summary>>
  setStatus: (projectContextId: string, itemId: string, status: InlineStatus) => Promise<RemoteResult<unknown>>
  retryBatch: (projectContextId: string, batchId: string) => Promise<unknown>
}

interface DragState {
  pointerId: number
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  moved: boolean
}

interface EmptyState {
  title: string
  detail: string
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return '请稍后重试。'
}

function panelCounts(summary: Summary | null): ProjectCounts | null {
  return summary?.projectCounts ?? null
}

function panelSources(summary: Summary | null): Source[] {
  return summary?.sources ?? []
}

function summaryCountsAfterStatusChange(
  summary: Summary,
  previousStatus: InlineStatus | undefined,
  nextStatus: InlineStatus,
): ProjectCounts | null {
  if (!summary.projectCounts || !previousStatus) return summary.projectCounts
  return moveProjectCount(summary.projectCounts, previousStatus, nextStatus)
}

/**
 * Ambient panel: a global manually-selected project overlay. The project list
 * is refreshed on every expansion; summary and mutation responses are guarded
 * by both request identity and the currently selected context id.
 */
export function Panel({ inject }: { inject?: PanelInjectFace }) {
  const [expanded, setExpanded] = useState(false)
  const [dockedEdge, setDockedEdge] = useState<DockEdge | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [filter, setFilter] = useState<InlineFilter>('all')
  const [projects, setProjects] = useState<PanelProject[]>([])
  const [selectedProjectContextId, setSelectedProjectContextId] = useState<string | null>(null)
  const [projectLoading, setProjectLoading] = useState(false)
  const [projectError, setProjectError] = useState<string | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const selectedProjectRef = useRef<string | null>(null)
  const projectRequestRef = useRef(0)
  const projectListReadyRef = useRef(false)
  const summaryRequestRef = useRef(0)
  const summaryRevisionRef = useRef(0)
  const itemMutationSequenceRef = useRef(new Map<string, number>())
  // A click that immediately follows a drag is the drag's release, not an
  // expand gesture; remember to swallow it.
  const suppressClickRef = useRef(false)

  const updateSelectedProject = (projectContextId: string | null) => {
    selectedProjectRef.current = projectContextId
    setSelectedProjectContextId(projectContextId)
  }

  // Move/up listeners live on the window so the drag keeps tracking even when
  // the pointer leaves the ball mid-drag.
  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true
      if (!drag.moved) return
      setPosition({ left: event.clientX - drag.offsetX, top: event.clientY - drag.offsetY })
    }

    const handlePointerUp = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const viewportWidth = window.innerWidth || document.documentElement.clientWidth
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight
      if (drag.moved) {
        const edge = computeDockedEdge(event.clientX, event.clientY, viewportWidth, viewportHeight)
        const snapped = snapBallPosition(edge, event.clientX, event.clientY, viewportWidth, viewportHeight)
        setDockedEdge(edge)
        setPosition(snapped)
        suppressClickRef.current = true
      }
      dragRef.current = null
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
    }
  }, [])

  /** Refresh project contexts whenever the global panel becomes visible. */
  useEffect(() => {
    if (!expanded) return
    const requestId = ++projectRequestRef.current
    let cancelled = false
    projectListReadyRef.current = false
    setProjectLoading(true)
    setProjectError(null)
    setSummary(null)
    setSummaryError(null)

    if (!inject) {
      updateSelectedProject(null)
      setProjects([])
      setProjectLoading(false)
      setProjectError('项目面板服务尚未就绪。')
      return
    }

    const applyProjects = (nextProjects: PanelProject[]) => {
      /* v8 ignore next -- a superseded list request is cancelled before its final request-id guard can be the deciding clause. */
      if (cancelled || requestId !== projectRequestRef.current) return
      const sortedProjects = sortPanelProjects(nextProjects)
      const nextSelection = resolveSelectedProjectContextId(
        sortedProjects,
        readStoredProjectContextId(),
        selectedProjectRef.current,
      )
      projectListReadyRef.current = true
      setProjects(sortedProjects)
      updateSelectedProject(nextSelection)
      setProjectLoading(false)
      if (nextSelection) storeProjectContextId(nextSelection)
    }

    const failProjects = (error: unknown) => {
      if (cancelled || requestId !== projectRequestRef.current) return
      projectListReadyRef.current = false
      setProjects([])
      updateSelectedProject(null)
      setProjectLoading(false)
      setProjectError(errorMessage(error))
    }

    try {
      void inject.listBoundProjects()
        .then((result) => {
          if (!result.ok) {
            failProjects(result.error)
            return
          }
          applyProjects(result.value)
        })
        .catch(failProjects)
    } catch (error) {
      failProjects(error)
    }

    return () => {
      cancelled = true
    }
  }, [expanded, inject])

  /** Fetch the selected context's complete summary after list/selection changes. */
  useEffect(() => {
    const projectContextId = selectedProjectContextId
    if (!expanded || !inject || !projectContextId || !projects.some((project) => project.projectContextId === projectContextId)) return
    if (!projectListReadyRef.current) return
    const requestId = ++summaryRequestRef.current
    ++summaryRevisionRef.current
    let cancelled = false
    setSummary(null)
    setSummaryError(null)

    const applySummary = (result: RemoteResult<Summary>) => {
      /* v8 ignore next -- the selected-context check is a final defense after cancellation/request identity already reject stale responses. */
      if (cancelled || requestId !== summaryRequestRef.current || selectedProjectRef.current !== projectContextId) return
      if (!result.ok) {
        setSummaryError(errorMessage(result.error))
        return
      }
      // Treat a mismatched response as an error instead of allowing a broken
      // host to put another project's data into the selected shell.
      if (result.value.context.id !== projectContextId) {
        setSummaryError('项目上下文响应不匹配。')
        return
      }
      setSummary(result.value)
    }

    const failSummary = (error: unknown) => {
      if (cancelled || requestId !== summaryRequestRef.current || selectedProjectRef.current !== projectContextId) return
      setSummaryError(errorMessage(error))
    }

    try {
      void inject.summary(projectContextId).then(applySummary).catch(failSummary)
    } catch (error) {
      failSummary(error)
    }

    return () => {
      cancelled = true
    }
  }, [expanded, inject, projectLoading, selectedProjectContextId])

  const handleProjectSelect = (projectContextId: string) => {
    /* v8 ignore next -- ProjectSelector only emits IDs from the current project list. */
    if (!projects.some((project) => project.projectContextId === projectContextId)) return
    summaryRevisionRef.current += 1
    updateSelectedProject(projectContextId)
    storeProjectContextId(projectContextId)
    setFilter('all')
    setSummary(null)
    setSummaryError(null)
  }

  const isCurrentProject = (projectContextId: string, revision: number) =>
    selectedProjectRef.current === projectContextId && summaryRevisionRef.current === revision

  const handleItemStatusChange = (itemId: string, status: InlineStatus) => {
    const projectContextId = selectedProjectContextId
    const currentSummary = summary
    /* v8 ignore next -- the status menu is rendered only for the selected summary context. */
    if (!inject || !projectContextId || !currentSummary || currentSummary.context.id !== projectContextId) return
    const previous = currentSummary.items.find((item) => item.id === itemId)?.status
    /* v8 ignore next -- selectRelevantItems only renders items with an inline status. */
    const previousStatus: InlineStatus | undefined = previous !== undefined && isInlineStatus(previous) ? previous : undefined
    const revision = summaryRevisionRef.current
    const mutationKey = `${projectContextId}\u0000${itemId}`
    const mutationSequence = (itemMutationSequenceRef.current.get(mutationKey) ?? 0) + 1
    itemMutationSequenceRef.current.set(mutationKey, mutationSequence)
    // Optimistic local update; it is scoped to the selected context.
    setSummary({
      ...currentSummary,
      items: updateItemStatus(currentSummary.items, itemId, status),
      projectCounts: summaryCountsAfterStatusChange(currentSummary, previousStatus, status),
    })

    const revert = () => {
      if (!previousStatus || !isCurrentProject(projectContextId, revision)) return
      if (itemMutationSequenceRef.current.get(mutationKey) !== mutationSequence) return
      /* v8 ignore start -- the revision/context guard prevents rollback after the summary changes project. */
      setSummary((current) => current && current.context.id === projectContextId
        ? {
          ...current,
          items: updateItemStatus(current.items, itemId, previousStatus),
          projectCounts: summaryCountsAfterStatusChange(current, status, previousStatus),
        }
        : current)
      /* v8 ignore stop */
    }

    try {
      void inject.setStatus(projectContextId, itemId, status).then((result) => {
        if (!result.ok) revert()
      }).catch(revert)
    } catch {
      revert()
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    suppressClickRef.current = false
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      moved: false,
    }
  }

  const handleClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    if (!expanded) {
      projectListReadyRef.current = false
      setProjectLoading(true)
    }
    setExpanded((value) => !value)
  }

  if (expanded) {
    const selectedProject = projects.find((project) => project.projectContextId === selectedProjectContextId) ?? null
    const activeProject = selectedProject !== null && selectedProjectContextId !== null
    const emptyState: EmptyState | undefined = projectLoading
      ? { title: '正在刷新项目…', detail: '正在读取已绑定的 Plane 项目。' }
      : projectError
        ? { title: '项目列表暂不可用', detail: projectError }
        : !activeProject
          ? { title: '尚未绑定项目', detail: '请先绑定一个 Plane 项目，然后重新展开面板。' }
          : summaryError
            ? { title: '项目数据暂不可用', detail: summaryError }
            : undefined
    const loading = activeProject && !projectLoading && summary === null && summaryError === null
    const projectName = selectedProject ? projectDisplayName(selectedProject, projects) : 'Ambient Plane'
    const shellStyle = resolveShellPlacement(
      dockedEdge,
      position,
      window.innerWidth || document.documentElement.clientWidth,
      window.innerHeight || document.documentElement.clientHeight,
    )
    return (
      <div
        className={styles.shell}
        data-testid="ambient-panel-shell"
        aria-label="ambient-panel-shell"
        style={shellStyle}
      >
        <button
          type="button"
          className={styles.closeButton}
          aria-label="close-panel"
          onClick={handleClick}
        >
          ×
        </button>
        <PanelContent
          projectName={projectName}
          projects={projects}
          selectedProjectContextId={selectedProjectContextId}
          projectsLoading={projectLoading}
          onProjectSelect={handleProjectSelect}
          items={summary?.items ?? []}
          sources={panelSources(summary)}
          projectCounts={panelCounts(summary)}
          failures={summary?.failures.map((failure) => failure.batch_id) ?? []}
          summaryLoading={loading}
          showSyncStatus={activeProject && !projectLoading && summaryError === null}
          projectUrl={summary ? projectPlaneUrl(summary.context) : '#'}
          emptyState={emptyState}
          filter={filter}
          onFilterChange={setFilter}
          onItemStatusChange={handleItemStatusChange}
        />
      </div>
    )
  }

  return (
    <button
      type="button"
      className={styles.ball}
      aria-label="ambient-project-panel"
      data-docked={dockedEdge ?? undefined}
      style={position ? { left: position.left, top: position.top } : undefined}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
    >
      <svg
        className={styles.glyph}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {/* kanban board: three columns with work cards */}
        <rect x="4" y="4.5" width="4.2" height="15" rx="1.5" />
        <rect x="9.9" y="4.5" width="4.2" height="15" rx="1.5" />
        <rect x="15.8" y="4.5" width="4.2" height="15" rx="1.5" />
        <path d="M5.6 8.2h1.6M5.6 11.6h1.6" />
        <path d="M11.5 8.2h1.6M11.5 11.6h1.6M11.5 15h1.6" />
        <path d="M17.4 11.6h1.6M17.4 15h1.6" />
      </svg>
    </button>
  )
}
