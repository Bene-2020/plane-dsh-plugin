import { afterEach, describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import type { ToolDefinition, ToolRunContext } from "@deepseek-ai/dsh-tools";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Storage } from "@ambient/storage";
import { FakePlaneAdapter } from "@ambient/plane";
import type { Config } from "./config.js";
import registerTools from "./tools.js";

const TMP_ROOT = join(fileURLToPath(new URL("../../..", import.meta.url)), ".tmp");
mkdirSync(TMP_ROOT, { recursive: true });

const EXPECTED_TOOL_NAMES = [
  "acknowledge_no_project_events",
  "bind_plane_project",
  "change_plane_binding",
  "decline_plane_binding",
  "get_plane_binding",
  "list_plane_projects",
  "record_project_events",
  "restore_plane_binding",
];

function minimalExec(): ToolRunContext {
  return { signal: new AbortController().signal } as unknown as ToolRunContext;
}

function minimalConfig(): Config {
  return {
    dbPath: ":memory:",
    planeBaseUrl: "https://api.plane.so",
    workspaceSlug: "acme",
    planeMode: "sdk",
    pollIntervalMs: 5000,
    autoCaptureDefault: true,
  };
}

async function registerAll(): Promise<{
  storage: Storage;
  plane: FakePlaneAdapter;
  register: ReturnType<typeof vi.fn>;
  definitions: ToolDefinition[];
}> {
  const storage = new Storage(":memory:");
  const plane = new FakePlaneAdapter();
  const register = vi.fn();
  const ctx = { tools: { register } } as unknown as Context;

  await registerTools(ctx, { storage, plane, config: minimalConfig() });

  const definitions = register.mock.calls.map(([definition]) => definition as ToolDefinition);
  return { storage, plane, register, definitions };
}

describe("registerTools", () => {
  it("registers all eight tools and executes list_plane_projects and get_plane_binding against storage and plane", async () => {
    const { storage, plane, register, definitions } = await registerAll();

    expect(register).toHaveBeenCalledTimes(8);
    expect(definitions.map((definition) => definition.name).sort()).toEqual(EXPECTED_TOOL_NAMES);

    const listTool = definitions.find((definition) => definition.name === "list_plane_projects")!;
    const bindingTool = definitions.find((definition) => definition.name === "get_plane_binding")!;

    const exec = minimalExec();
    const projects = await listTool.execute({}, exec);
    expect(Array.isArray(projects)).toBe(true);
    expect(projects).toEqual(await plane.listProjects());

    const binding = await bindingTool.execute({ cwd: "/nonexistent" }, exec);
    expect(binding).toBeNull();
  });
});

describe("binding mutation tools", () => {
  const createdDirs: string[] = [];

  afterEach(() => {
    for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tempCwd(): string {
    const dir = mkdtempSync(join(TMP_ROOT, "tools-"));
    createdDirs.push(dir);
    return dir;
  }

  function tool(definitions: ToolDefinition[], name: string): ToolDefinition {
    const definition = definitions.find((candidate) => candidate.name === name);
    expect(definition).toBeDefined();
    return definition!;
  }

  it("bind_plane_project binds the cwd and persists the project binding", async () => {
    const cwd = tempCwd();
    const { storage, definitions } = await registerAll();

    const result = await tool(definitions, "bind_plane_project").execute(
      { cwd, workspaceSlug: "acme", planeProjectId: "proj-1" },
      minimalExec(),
    );
    expect(result).not.toBeNull();

    const context = storage.getContextByCwd(cwd);
    expect(context).not.toBeNull();
    expect(context!.planeProjectId).toBe("proj-1");
  });

  it("change_plane_binding rebinds an existing binding to a new project", async () => {
    const cwd = tempCwd();
    const { storage, definitions } = await registerAll();

    await tool(definitions, "bind_plane_project").execute(
      { cwd, workspaceSlug: "acme", planeProjectId: "proj-1" },
      minimalExec(),
    );

    const result = await tool(definitions, "change_plane_binding").execute(
      { cwd, workspaceSlug: "acme", planeProjectId: "proj-2" },
      minimalExec(),
    );
    expect(result).not.toBeNull();

    expect(storage.getContextByCwd(cwd)!.planeProjectId).toBe("proj-2");
  });

  it("decline_plane_binding records a declined binding preference", async () => {
    const cwd = tempCwd();
    const { storage, definitions } = await registerAll();

    const result = await tool(definitions, "decline_plane_binding").execute({ cwd }, minimalExec());
    expect(result).not.toBeNull();
    expect(result).toMatchObject({ preference: "declined" });

    expect(storage.getBindingPreference(cwd)).not.toBeNull();
  });

  it("restore_plane_binding clears a declined binding preference", async () => {
    const cwd = tempCwd();
    const { storage, definitions } = await registerAll();

    await tool(definitions, "decline_plane_binding").execute({ cwd }, minimalExec());
    expect(storage.getBindingPreference(cwd)).not.toBeNull();

    const result = await tool(definitions, "restore_plane_binding").execute({ cwd }, minimalExec());
    expect(result).not.toBeNull();

    expect(storage.getBindingPreference(cwd)).toBeNull();
  });
});

describe("capture tools", () => {
  const createdDirs: string[] = [];

  afterEach(() => {
    for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  // cwds under TMP_ROOT sit inside the repository, so they share one git
  // workspace identity; a second, distinct context needs a cwd outside it.
  function repoCwd(): string {
    const dir = mkdtempSync(join(TMP_ROOT, "capture-"));
    createdDirs.push(dir);
    return dir;
  }

  function outsideCwd(): string {
    const dir = mkdtempSync(join(tmpdir(), "ambient-capture-"));
    createdDirs.push(dir);
    return dir;
  }

  const validEvent = { type: "task", title: "Add login", summary: "Implement the login flow", sourceExcerpt: "login.ts" } as const;

  function tool(definitions: ToolDefinition[], name: string): ToolDefinition {
    const definition = definitions.find((candidate) => candidate.name === name);
    expect(definition).toBeDefined();
    return definition!;
  }

  function bindFirst(storage: Storage): { projectContextId: string } {
    const context = storage.bindContext(
      { cwd: repoCwd(), planeBaseUrl: "https://api.plane.so", workspaceSlug: "acme", planeProjectId: "proj-1" },
      false,
    );
    return { projectContextId: context.id };
  }

  it("record_project_events accepts a valid batch and persists it", async () => {
    const { storage, definitions } = await registerAll();
    const { projectContextId } = bindFirst(storage);

    const batch = { projectContextId, sessionId: "s1", turnId: "t1", events: [validEvent] };
    const result = await tool(definitions, "record_project_events").execute(batch, minimalExec());

    expect(result).toMatchObject({ status: "accepted", duplicate: false });
    expect(storage.didRecordProjectEvents(projectContextId, "s1", "t1")).toBe(true);
  });

  it("record_project_events rejects an empty batch", async () => {
    const { storage, definitions } = await registerAll();
    const { projectContextId } = bindFirst(storage);

    await expect(
      tool(definitions, "record_project_events").execute({ projectContextId, sessionId: "s1", turnId: "t1", events: [] }, minimalExec()),
    ).rejects.toThrow();
  });

  it("record_project_events rejects an unbound project context id", async () => {
    const { definitions } = await registerAll();

    await expect(
      tool(definitions, "record_project_events").execute({ projectContextId: "project_999", sessionId: "s1", turnId: "t1", events: [validEvent] }, minimalExec()),
    ).rejects.toThrow();
  });

  it("record_project_events rejects when automatic capture is disabled for the context", async () => {
    const { storage, definitions } = await registerAll();
    const { projectContextId } = bindFirst(storage);

    const disabledContext = storage.bindContext(
      { cwd: outsideCwd(), planeBaseUrl: "https://api.plane.so", workspaceSlug: "acme", planeProjectId: "proj-1", autoCaptureEnabled: false },
      false,
    );
    expect(disabledContext.id).not.toBe(projectContextId);
    expect(disabledContext.autoCaptureEnabled).toBe(false);

    await expect(
      tool(definitions, "record_project_events").execute({ projectContextId: disabledContext.id, sessionId: "s1", turnId: "t1", events: [validEvent] }, minimalExec()),
    ).rejects.toThrow(/Automatic capture is disabled/);
  });

  it("acknowledge_no_project_events records a no-event review", async () => {
    const { storage, definitions } = await registerAll();
    const { projectContextId } = bindFirst(storage);

    const result = await tool(definitions, "acknowledge_no_project_events").execute({ projectContextId, sessionId: "s1", turnId: "t2" }, minimalExec());

    expect(result).toMatchObject({ status: "acknowledged" });
    expect(storage.didAcknowledgeNoProjectEvents(projectContextId, "s1", "t2")).toBe(true);
  });

  it("acknowledge_no_project_events rejects an unbound project context id", async () => {
    const { definitions } = await registerAll();

    await expect(
      tool(definitions, "acknowledge_no_project_events").execute({ projectContextId: "project_999", sessionId: "s1", turnId: "t2" }, minimalExec()),
    ).rejects.toThrow();
  });
});
