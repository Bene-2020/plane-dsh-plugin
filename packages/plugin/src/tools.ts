import type { Context } from "@deepseek-ai/cordis";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { eventBatchSchema, noProjectEventsReviewSchema } from "@ambient/core";
import type { PlaneAdapter } from "@ambient/plane";
import type { Storage } from "@ambient/storage";
import type { Config } from "./config.js";

export interface ToolDeps {
  storage: Storage;
  plane: PlaneAdapter;
  config: Config;
}

export function registerTools(ctx: Context, deps: ToolDeps): void {
  ctx.tools.register(
    defineTool({
      name: "list_plane_projects",
      description: "List the Plane projects available in the configured workspace.",
      parameters: {},
      output: {
        schema: { type: "array", items: { type: "json" } },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute() {
        return (await deps.plane.listProjects()).map((project) => ({ ...project }));
      },
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "get_plane_binding",
      description: "Resolve the Plane project binding for a working directory, or null when unbound.",
      parameters: {
        cwd: { type: "string", required: true, description: "Absolute working directory path to resolve the binding for." },
      },
      output: {
        schema: { oneOf: [{ type: "object", additionalProperties: true }, { type: "null" }] },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute(args) {
        const context = deps.storage.getContextByCwd(args.cwd);
        return context ? { ...context } : null;
      },
    }),
  );

  const bindingParameters = {
    cwd: { type: "string", required: true, description: "Absolute working directory path to bind." },
    planeBaseUrl: { type: "string", description: "Plane API base URL; defaults to the configured planeBaseUrl." },
    workspaceSlug: { type: "string", required: true, description: "Plane workspace slug." },
    planeProjectId: { type: "string", required: true, description: "Plane project id to bind." },
    planeProjectName: { type: "string", description: "Optional human-readable Plane project name." },
    autoCaptureEnabled: { type: "boolean", description: "Whether automatic event capture is enabled for this binding." },
  } as const;

  ctx.tools.register(
    defineTool({
      name: "bind_plane_project",
      description: "Bind a working directory to a Plane project, persisting the binding.",
      parameters: bindingParameters,
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute(args) {
        const context = deps.storage.bindContext({ ...args, planeBaseUrl: args.planeBaseUrl ?? deps.config.planeBaseUrl }, false);
        return { ...context };
      },
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "change_plane_binding",
      description: "Rebind a working directory's existing Plane project binding to a different project.",
      parameters: bindingParameters,
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute(args) {
        const context = deps.storage.bindContext({ ...args, planeBaseUrl: args.planeBaseUrl ?? deps.config.planeBaseUrl }, true);
        return { ...context };
      },
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "decline_plane_binding",
      description: "Record an explicit preference to decline Plane project binding for a working directory.",
      parameters: {
        cwd: { type: "string", required: true, description: "Absolute working directory path to decline binding for." },
      },
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute(args) {
        return { ...deps.storage.declineBinding(args.cwd) };
      },
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "restore_plane_binding",
      description: "Clear a declined binding preference so Plane project binding may be offered again for a working directory.",
      parameters: {
        cwd: { type: "string", required: true, description: "Absolute working directory path to restore binding for." },
      },
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute(args) {
        return { ...deps.storage.restoreBinding(args.cwd) };
      },
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "record_project_events",
      description: "Record a batch of captured work events for the bound Plane project, to be synced later.",
      parameters: {
        projectContextId: { type: "string", required: true, description: "Project context id returned by a prior bind operation." },
        sessionId: { type: "string", required: true, description: "Session id the events were captured in." },
        turnId: { type: "string", required: true, description: "Turn id the events were captured in; a unique batch key." },
        events: {
          type: "array",
          required: true,
          description: "Captured work events to record (task, bug, decision, idea, risk, milestone, progress, completed, plan).",
          items: { type: "object", additionalProperties: true },
        },
      },
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute(args) {
        const input = eventBatchSchema.parse(args);
        const context = deps.storage.getContext(input.projectContextId);
        if (!context) throw new Error("No project context is bound for this projectContextId");
        if (!context.autoCaptureEnabled) throw new Error("Automatic capture is disabled for this project context");
        const result = deps.storage.enqueueBatch(input);
        return { status: "accepted", ...result };
      },
    }),
  );

  ctx.tools.register(
    defineTool({
      name: "acknowledge_no_project_events",
      description: "Acknowledge that no meaningful work events occurred for the bound Plane project in a turn, suppressing re-prompts.",
      parameters: {
        projectContextId: { type: "string", required: true, description: "Project context id returned by a prior bind operation." },
        sessionId: { type: "string", required: true, description: "Session id the no-event review belongs to." },
        turnId: { type: "string", required: true, description: "Turn id the no-event review belongs to; a unique review key." },
      },
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
      },
      async execute(args) {
        const input = noProjectEventsReviewSchema.parse(args);
        const context = deps.storage.getContext(input.projectContextId);
        if (!context) throw new Error("No project context is bound for this projectContextId");
        if (!context.autoCaptureEnabled) throw new Error("Automatic capture is disabled for this project context");
        return { ...deps.storage.acknowledgeNoProjectEvents(input) };
      },
    }),
  );
}

export default registerTools;
