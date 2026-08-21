/**
 * Public JSON-safe wire types of the Ambient core package. This is the single
 * declaration home for the types the host plugin's `@Remote` boundary uses;
 * `./index.ts` re-exports them and the package manifest exposes them through
 * the `./types` subpath, which the Typert generator's `remote-client`
 * declarations import (`@ambient/core/types`).
 */
import { lifecycleStates } from "./index.js";
import type { EventType, ProjectContextInput, ProjectionStatus, RecordKind } from "./index.js";

/** Lifecycle state of a Plane item as recorded by Ambient. */
export type LifecycleState = (typeof lifecycleStates)[number];

/** A bound Plane project context. */
export interface ProjectContext extends ProjectContextInput {
  id: string;
  canonicalCwd: string;
  workspaceIdentity?: string;
  autoCaptureEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A Plane work item snapshot as surfaced by Ambient. */
export interface PlaneItem {
  id: string;
  identifier: string;
  title: string;
  description?: string;
  parentId?: string;
  stateId?: string;
  stateName?: string;
  status?: LifecycleState;
  kind?: RecordKind;
  dueDate?: string | null;
  projectId?: string;
  url?: string;
  isSystemCreated?: boolean;
  updatedAt?: string;
  archived?: boolean;
}

/** One source reference tracked by the projection. */
export interface SourceReference {
  id: number;
  batchId: string;
  eventId: string;
  remoteSourceId: string;
  planeItemId: string | null;
  sessionId: string;
  turnId: string;
  eventType: EventType;
  summary: string;
  sourceExcerpt: string;
  observedAt: string;
  createdAt: string;
  projectionStatus: ProjectionStatus;
  projectionAttempts: number;
  projectionError: string | null;
  projectedAt: string | null;
}
