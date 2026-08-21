import type { Context } from "@deepseek-ai/cordis";
import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import type { LifecycleState, PlaneItem, ProjectContext, SourceReference } from "@ambient/core";
import type { EventCoordinator } from "@ambient/plane";
import type { Storage } from "@ambient/storage";

export interface PanelDeps {
  storage: Storage;
  coordinator: EventCoordinator;
}

/**
 * A project option for the global overlay. `projectContextId` is the only
 * selection key; the display fields are deliberately descriptive and are not
 * used to resolve a summary or mutation.
 */
export interface PanelProject {
  projectContextId: string;
  name: string;
  workspaceSlug: string;
  localContext: string;
  planeProjectId: string;
}

const inlineStatuses = ["captured", "planned", "in_progress", "done"] as const;
type InlineStatus = (typeof inlineStatuses)[number];

function isInlineStatus(value: unknown): value is InlineStatus {
  return typeof value === "string" && inlineStatuses.includes(value as InlineStatus);
}

export function countProjectItems(items: PlaneItem[]): { total: number; byStatus: Record<InlineStatus, number> } {
  const byStatus: Record<InlineStatus, number> = { captured: 0, planned: 0, in_progress: 0, done: 0 };
  for (const item of items) if (!item.archived && isInlineStatus(item.status)) byStatus[item.status] += 1;
  return { total: Object.values(byStatus).reduce((total, count) => total + count, 0), byStatus };
}

function getContext(storage: Storage, contextId: string): ProjectContext {
  const context = storage.getContext(contextId);
  if (!context) throw new Error("Project context not found");
  return context;
}

function contextForItem(storage: Storage, projectContextId: string, itemId: string): ProjectContext {
  const context = getContext(storage, projectContextId);
  const cached = storage.getCachedItem(itemId);
  if (!cached || cached.contextId !== projectContextId) throw new Error("Project item does not belong to this project context");
  return context;
}

function localContextName(canonicalCwd: string): string {
  const normalized = canonicalCwd.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return "/";
  return normalized.slice(normalized.lastIndexOf("/") + 1) || normalized;
}

function panelProject(context: ProjectContext): PanelProject {
  return {
    projectContextId: context.id,
    name: context.planeProjectName ?? context.planeProjectId,
    workspaceSlug: context.workspaceSlug,
    localContext: localContextName(context.canonicalCwd),
    planeProjectId: context.planeProjectId,
  };
}

export function listBoundProjects({ storage }: Pick<PanelDeps, "storage">): PanelProject[] {
  return storage
    .listProjectContexts()
    .map(panelProject)
    .sort((left, right) => left.projectContextId.localeCompare(right.projectContextId));
}

/** One failed outbox batch row surfaced by the panel summary. */
export interface FailedBatch {
  batch_id: string;
  status: string;
  attempts: number;
  last_error: string | null;
  accepted_at: string;
}

export interface PanelSummary {
  context: ProjectContext;
  items: Array<PlaneItem & { isSystemCreated: boolean }>;
  projectCounts: ReturnType<typeof countProjectItems> | null;
  sources: SourceReference[];
  failures: FailedBatch[];
}

export async function buildPanelSummary({ storage, coordinator }: PanelDeps, projectContextId: string): Promise<PanelSummary> {
  const context = getContext(storage, projectContextId);
  let projectCounts: PanelSummary["projectCounts"];
  try {
    projectCounts = countProjectItems(await coordinator.refreshCache(context));
  } catch {
    // Keep the cached items visible, but make the unavailable count explicit
    // so the client never mistakes a partial cache for project-wide counts.
    projectCounts = null;
  }
  return {
    context,
    items: storage.listAllCachedItems(context.id),
    projectCounts,
    sources: storage.listSources(context.id).slice(0, 100),
    failures: storage.listFailedBatches(context.id) as FailedBatch[],
  };
}

export async function changeItemStatus({ storage, coordinator }: PanelDeps, projectContextId: string, itemId: string, status: LifecycleState): Promise<PlaneItem> {
  return coordinator.changeStatus(contextForItem(storage, projectContextId, itemId), itemId, status);
}

export function retryOutboxBatch({ storage }: Pick<PanelDeps, "storage">, projectContextId: string, batchId: string): void {
  storage.retryBatch(batchId, projectContextId);
}

export class AmbientPanelGateway extends TypertRemoteService {
  constructor(ctx: Context, private readonly deps: PanelDeps) {
    super(ctx, "ambientPanel");
  }

  @Remote("summary")
  summary(projectContextId: string): Promise<PanelSummary> {
    return buildPanelSummary(this.deps, projectContextId);
  }

  @Remote("listBoundProjects")
  listBoundProjects(): PanelProject[] {
    return listBoundProjects(this.deps);
  }

  @Remote("setStatus")
  async setStatus(projectContextId: string, itemId: string, status: LifecycleState): Promise<PlaneItem> {
    return changeItemStatus(this.deps, projectContextId, itemId, status);
  }

  @Remote("retryBatch")
  retryBatch(projectContextId: string, batchId: string): void {
    return retryOutboxBatch(this.deps, projectContextId, batchId);
  }
}
