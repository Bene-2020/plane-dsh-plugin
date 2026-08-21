import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pluginLib = join(root, "packages/plugin/lib");
const clientLib = join(root, "packages/client/lib");
const output = join(root, "lib");

function requireFile(file) {
  if (!existsSync(file) || !statSync(file).isFile()) {
    throw new Error(`missing build output: ${relative(root, file)}`);
  }
}

function copyFile(source, target) {
  requireFile(source);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target);
}

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

copyFile(join(pluginLib, "index.js"), join(output, "index.js"));
copyFile(join(pluginLib, "typert.host.js"), join(output, "typert.host.js"));
copyFile(join(pluginLib, "typert.host.d.ts"), join(output, "typert.host.d.ts"));
copyFile(join(pluginLib, "typert.remote-client.js"), join(output, "typert.remote-client.js"));
copyFile(join(pluginLib, "typert.remote-client.d.ts"), join(output, "typert.remote-client.d.ts"));
for (const file of ["config.d.ts", "index.d.ts"]) {
  copyFile(join(pluginLib, "types", file), join(output, "types", file));
}

const remoteTypes = readFileSync(join(pluginLib, "types", "remote.d.ts"), "utf8")
  .replace(
    'import type { LifecycleState, PlaneItem, ProjectContext, SourceReference } from "@ambient/core";',
    'import type { LifecycleState, PlaneItem, ProjectContext, SourceReference } from "./types.js";',
  )
  .replace('import type { EventCoordinator } from "@ambient/plane";', "type EventCoordinator = unknown;")
  .replace('import type { Storage } from "@ambient/storage";', "type Storage = unknown;");
mkdirSync(join(output, "types"), { recursive: true });
writeFileSync(join(output, "types", "remote.d.ts"), remoteTypes);
writeFileSync(
  join(output, "types", "types.d.ts"),
  `/** Public wire types exposed by the publishable plane-dsh-plugin bundle. */
export type LifecycleState = "captured" | "planned" | "in_progress" | "done" | "dropped";
export type RecordKind = "task" | "bug" | "decision" | "idea" | "risk" | "milestone";
export type EventType = "task" | "bug" | "decision" | "idea" | "risk" | "milestone" | "progress" | "completed" | "plan";
export type ProjectionStatus = "pending" | "failed" | "completed";
export interface ProjectContext {
  id: string;
  cwd: string;
  canonicalCwd: string;
  planeBaseUrl: string;
  workspaceSlug: string;
  planeProjectId: string;
  planeProjectName?: string;
  autoCaptureEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface PanelProject {
  projectContextId: string;
  name: string;
  workspaceSlug: string;
  localContext: string;
  planeProjectId: string;
}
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
export type { FailedBatch, PanelSummary } from "./remote.js";
`,
);
copyFile(join(pluginLib, "types", "types.js"), join(output, "types", "types.js"));

copyFile(join(clientLib, "client.js"), join(output, "client.js"));
copyFile(join(clientLib, "invariant.js"), join(output, "invariant.js"));

// The workspace packages deliberately keep their development identities. The
// release package is the single DSH loader entry, so generated Typert metadata
// and the client module banner must be rewritten to the published identity.
const identityReplacements = [
  ["@ambient/dsh-plugin", "plane-dsh-plugin"],
  ["@deepseek-ai/dsh-client-ambient", "plane-dsh-plugin"],
  ["@ambient/core/types", "plane-dsh-plugin/types"],
];
const clientSourceRoot = `${root}/packages/client/src/client/`;

function stripSourceMappingURL(source) {
  return source.replace(/^[ \t]*\/\/[#@]\s*sourceMappingURL=.*(?:\r?\n|$)/gm, "");
}

function normalizeCssVirtualIds(source) {
  return source.replace(
    /^([ \t]*\/\/#region[ \t]+\\0dsh-css:)(.*)$/gm,
    (line, prefix, id) => {
      if (!id.startsWith(clientSourceRoot)) return line;
      return `${prefix}./client/${id.slice(clientSourceRoot.length)}`;
    },
  );
}

function rewriteIdentity(file) {
  const original = readFileSync(file, "utf8");
  let rewritten = original;
  for (const [from, to] of identityReplacements) {
    rewritten = rewritten.replaceAll(from, to);
  }
  rewritten = stripSourceMappingURL(rewritten);
  rewritten = normalizeCssVirtualIds(rewritten);
  if (rewritten !== original) {
    writeFileSync(file, rewritten);
  }
}

function rewriteTree(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      rewriteTree(file);
    } else if (entry.isFile() && (file.endsWith(".js") || file.endsWith(".d.ts"))) {
      rewriteIdentity(file);
    }
  }
}

rewriteTree(output);
console.log(`assembled ${relative(root, output)} from internal host/client builds`);
