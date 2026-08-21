import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import styles from './Panel.module.css'
import {
  STATUS_OPTIONS,
  filterVisibleItems,
  getStatusCounts,
  isInlineStatus,
  projectDisplayName,
  selectRelevantItems,
  type InlineFilter,
  type InlineStatus,
  type Item,
  type PanelProject,
  type ProjectCounts,
  type Source,
} from './model.js'

export interface PanelEmptyState {
  title: string
  detail: string
}

export interface PanelContentProps {
  projectName: string
  projects?: PanelProject[]
  selectedProjectContextId?: string | null
  projectsLoading?: boolean
  onProjectSelect?: (projectContextId: string) => void
  items: Item[]
  sources?: Source[]
  projectCounts?: ProjectCounts | null
  failures: string[]
  summaryLoading?: boolean
  showSyncStatus?: boolean
  projectUrl?: string
  emptyState?: PanelEmptyState
  filter: InlineFilter
  onFilterChange: (filter: InlineFilter) => void
  onItemStatusChange: (itemId: string, status: InlineStatus) => void
}

interface ProjectSelectorProps {
  projects: PanelProject[]
  selectedProjectContextId: string | null | undefined
  loading: boolean
  onSelect: (projectContextId: string) => void
}

function ProjectSelector({ projects, selectedProjectContextId, loading, onSelect }: ProjectSelectorProps) {
  const [open, setOpen] = useState(false)
  const selected = projects.find((project) => project.projectContextId === selectedProjectContextId) ?? projects[0]
  const [highlightedProjectContextId, setHighlightedProjectContextId] = useState(selected!.projectContextId)
  const selectorRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && selectorRef.current?.contains(event.target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open])

  useEffect(() => {
    if (!open) return
    const next = highlightedProjectContextId
    optionRefs.current[next]?.focus()
  }, [highlightedProjectContextId, open, projects, selected!.projectContextId])

  const openMenu = (direction: 'next' | 'previous' = 'next') => {
    const fallback = selected!.projectContextId
    const index = projects.findIndex((project) => project.projectContextId === fallback)
    const nextIndex = direction === 'previous'
      ? Math.max(0, index - 1)
      : Math.min(projects.length - 1, Math.max(0, index + 1))
    setHighlightedProjectContextId(projects[nextIndex]!.projectContextId)
    setOpen(true)
  }

  const moveHighlight = (direction: 1 | -1) => {
    const index = projects.findIndex((project) => project.projectContextId === highlightedProjectContextId)
    const nextIndex = (Math.max(index, 0) + direction + projects.length) % projects.length
    setHighlightedProjectContextId(projects[nextIndex]!.projectContextId)
  }

  const selectAndClose = (projectContextId: string) => {
    onSelect(projectContextId)
    setHighlightedProjectContextId(projectContextId)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      openMenu('next')
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu('previous')
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setHighlightedProjectContextId(selected!.projectContextId)
      setOpen((value) => !value)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      setOpen(false)
    }
  }

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, projectContextId: string) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveHighlight(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveHighlight(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setHighlightedProjectContextId(projects[0]!.projectContextId)
    } else if (event.key === 'End') {
      event.preventDefault()
      setHighlightedProjectContextId(projects[projects.length - 1]!.projectContextId)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      selectAndClose(projectContextId)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div ref={selectorRef} className={styles.projectSelector}>
      <button
        ref={triggerRef}
        id="ambient-project-selector-trigger"
        type="button"
        className={styles.projectSelectorTrigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="ambient-project-selector-menu"
        aria-busy={loading}
        disabled={loading || projects.length === 0}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={styles.projectSelectorLabel} title={projectDisplayName(selected!, projects)}>
          {projectDisplayName(selected!, projects)}
        </span>
        <span className={styles.projectSelectorChevron} aria-hidden="true" />
      </button>
      {open && (
        <div id="ambient-project-selector-menu" className={styles.projectSelectorMenu} role="listbox" aria-label="选择 Plane 项目">
          {projects.map((project) => {
            const label = projectDisplayName(project, projects)
            const isSelected = project.projectContextId === selectedProjectContextId
            const isHighlighted = project.projectContextId === highlightedProjectContextId
            return (
              <button
                key={project.projectContextId}
                ref={(element) => { optionRefs.current[project.projectContextId] = element }}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={isHighlighted ? 0 : -1}
                className={isSelected || isHighlighted ? `${styles.projectOption} ${styles.projectOptionCurrent}` : styles.projectOption}
                title={label}
                onClick={() => selectAndClose(project.projectContextId)}
                onKeyDown={(event) => handleOptionKeyDown(event, project.projectContextId)}
              >
                <span className={styles.projectOptionLabel}>{label}</span>
                {isSelected && <span className={styles.projectOptionCheck} aria-hidden="true">✓</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Presentational project summary driven entirely by plain props. */
export function PanelContent({
  projectName,
  projects = [],
  selectedProjectContextId,
  projectsLoading = false,
  onProjectSelect,
  items,
  sources = [],
  projectCounts,
  failures,
  summaryLoading = false,
  showSyncStatus = true,
  projectUrl = '#',
  emptyState,
  filter,
  onFilterChange,
  onItemStatusChange,
}: PanelContentProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const counts = projectCounts?.byStatus ?? getStatusCounts(items)
  const visibleItems = filterVisibleItems(selectRelevantItems(items, sources, filter), filter)
  const syncHealthy = failures.length === 0

  useEffect(() => {
    if (!openMenuId) return
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-status-menu-root="true"]')) setOpenMenuId(null)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [openMenuId])

  return (
    <section className={styles.content} aria-label="Ambient project inline card">
      <header className={styles.contentHeader}>
        <div className={styles.projectHeading}>
          {projects.length > 1 && onProjectSelect ? (
            <ProjectSelector
              projects={projects}
              selectedProjectContextId={selectedProjectContextId}
              loading={projectsLoading}
              onSelect={onProjectSelect}
            />
          ) : (
            <h1 className={styles.projectName} title={projectName}>{projectName}</h1>
          )}
          {showSyncStatus && (
            <span className={syncHealthy && !summaryLoading ? styles.syncHealth : `${styles.syncHealth} ${styles.syncHealthUnhealthy}`}>
              <span className={styles.syncDot} aria-hidden="true" />
              {summaryLoading ? '加载中…' : syncHealthy ? '同步正常' : `${failures.length} 个待同步`}
            </span>
          )}
        </div>
      </header>

      {emptyState ? (
        <div className={styles.emptyState} role="status" aria-live="polite">
          <strong className={styles.emptyStateTitle}>{emptyState.title}</strong>
          <span className={styles.emptyStateDetail}>{emptyState.detail}</span>
        </div>
      ) : (
        <>
          <div className={styles.contentBody}>
            <div className={styles.statusRail} role="tablist" aria-label="项目状态筛选">
              {STATUS_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === option.value}
                  aria-label={`${option.label}，${counts[option.value]}`}
                  className={styles.statusTarget}
                  onClick={() => onFilterChange(option.value)}
                >
                  <span className={styles.statusTargetLabel}>{option.label}</span>
                  <span className={styles.statusTargetCount}>{counts[option.value]}</span>
                </button>
              ))}
            </div>

            <div className={styles.workList} aria-live="polite">
              {summaryLoading ? (
                <div className={styles.loadingState}>正在加载工作项…</div>
              ) : (
                <>
                  {visibleItems.map((item) => {
                    /* v8 ignore next -- the list is routed through selectRelevantItems, which drops every non-inline status, so the fallback arm is unreachable for rendered items. */
                    const status = isInlineStatus(item.status) ? item.status : 'captured'
                    /* v8 ignore next -- same routing: every rendered status is inline, so find() always succeeds and the ?? arm never fires. */
                    const option = STATUS_OPTIONS.find((candidate) => candidate.value === status) ?? STATUS_OPTIONS[0]
                    const menuOpen = openMenuId === item.id
                    return (
                      <article key={item.id} className={styles.workItem} aria-label={`${item.identifier} ${item.title}`}>
                        <div className={styles.workItemMain}>
                          <div className={styles.workItemMeta}>
                            <span className={styles.workItemIdentifier}>{item.identifier}</span>
                            <span className={styles.statusMenuWrap} data-status-menu-root="true">
                              <button
                                type="button"
                                className={`${styles.statusChip} ${styles[`tone-${option.tone}`]}`}
                                aria-haspopup="menu"
                                aria-expanded={menuOpen}
                                aria-label={`更改 ${item.identifier} 状态`}
                                onClick={() => setOpenMenuId((current) => (current === item.id ? null : item.id))}
                                onKeyDown={(event) => {
                                  if (event.key === 'Escape') setOpenMenuId(null)
                                }}
                              >
                                <span className={styles.statusChipDot} aria-hidden="true" />
                                {option.cardLabel}
                                <span className={styles.statusChipChevron} aria-hidden="true" />
                              </button>
                              {menuOpen && (
                                <div className={styles.statusMenu} role="menu" aria-label={`${item.identifier} 状态选项`}>
                                  {STATUS_OPTIONS.map((nextOption) => (
                                    <button
                                      key={nextOption.value}
                                      type="button"
                                      role="menuitem"
                                      className={nextOption.value === status ? `${styles.menuItem} ${styles.menuItemCurrent}` : styles.menuItem}
                                      onClick={() => {
                                        setOpenMenuId(null)
                                        onItemStatusChange(item.id, nextOption.value)
                                      }}
                                    >
                                      <span className={`${styles.menuDot} ${styles[`tone-${nextOption.tone}`]}`} aria-hidden="true" />
                                      {nextOption.label}
                                      {nextOption.value === status && <span className={styles.menuCheck} aria-hidden="true">✓</span>}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </span>
                          </div>
                          <h2 className={styles.workItemTitle} title={item.title}>{item.title}</h2>
                        </div>
                      </article>
                    )
                  })}
                  {!visibleItems.length && <div className={styles.emptyList}>当前状态下没有工作项</div>}
                </>
              )}
            </div>
          </div>

          <footer className={styles.contentFooter}>
            <a
              className={styles.planeCta}
              href={projectUrl}
              target="_blank"
              rel="noreferrer"
              aria-disabled={projectUrl === '#'}
              onClick={(event) => { if (projectUrl === '#') event.preventDefault() }}
            >
              在 Plane 中打开 ↗
            </a>
          </footer>
        </>
      )}
    </section>
  )
}
