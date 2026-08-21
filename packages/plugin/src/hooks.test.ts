import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import { Storage } from "@ambient/storage";
import { registerAuditHooks } from "./hooks.js";

const TMP_ROOT = join(fileURLToPath(new URL("../../..", import.meta.url)), ".tmp");

/**
 * Minimal projections of the payloads handed to the audit listeners.
 * `agent/turn-stopping` is serial with payload { agent, turn, signal } and must
 * NEVER call agent.steer(); `session/disposed` is emit with the Session object.
 */
interface TurnStoppingAgent {
  session: { header: { id: string; cwd?: string } };
  steer: ReturnType<typeof vi.fn>;
}

interface TurnStoppingPayload {
  agent: TurnStoppingAgent;
  turn: number;
  signal: AbortSignal;
}

type HookListener = (payload: unknown) => unknown;

describe("registerAuditHooks", () => {
  const createdDirs: string[] = [];

  beforeAll(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
  });

  afterEach(() => {
    for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function registerOnce(): {
    storage: Storage;
    ctx: { on: ReturnType<typeof vi.fn> };
    listeners: Map<string, HookListener>;
  } {
    const storage = new Storage(":memory:");
    const listeners = new Map<string, HookListener>();
    const ctx = {
      on: vi.fn((event: string, fn: HookListener) => {
        listeners.set(event, fn);
      }),
    };
    registerAuditHooks(ctx as unknown as Context, storage);
    return { storage, ctx, listeners };
  }

  function bindContext(storage: Storage): { id: string; cwd: string } {
    const cwd = mkdtempSync(join(TMP_ROOT, "hooks-"));
    createdDirs.push(cwd);
    return storage.bindContext({
      cwd,
      workspaceSlug: "acme",
      planeProjectId: "proj-1",
      planeBaseUrl: "https://api.plane.so",
    });
  }

  it("registers both agent/turn-stopping and session/disposed listeners", () => {
    const { ctx, listeners } = registerOnce();
    expect(ctx.on).toHaveBeenCalledTimes(2);
    expect(ctx.on).toHaveBeenCalledWith("agent/turn-stopping", expect.any(Function));
    expect(ctx.on).toHaveBeenCalledWith("session/disposed", expect.any(Function));
    expect(listeners.has("agent/turn-stopping")).toBe(true);
    expect(listeners.has("session/disposed")).toBe(true);
  });

  it("turn-stopping with a bound context and recorded batch audits Stop and never steers", () => {
    const { storage, listeners } = registerOnce();
    const context = bindContext(storage);
    storage.enqueueBatch({
      projectContextId: context.id,
      sessionId: "s1",
      turnId: "1",
      events: [{ type: "task", title: "t", summary: "s", sourceExcerpt: "x", userDirected: false }],
    });

    const agent: TurnStoppingAgent = {
      session: { header: { id: "s1", cwd: context.cwd } },
      steer: vi.fn(),
    };
    const listener = listeners.get("agent/turn-stopping");
    expect(listener).toBeDefined();
    listener!({ agent, turn: 1, signal: new AbortController().signal });

    expect(storage.hasHookAudit("s1", "Stop")).toBe(true);
    expect(agent.steer).not.toHaveBeenCalled();
  });

  it("turn-stopping with no recorded batch still audits Stop and never steers", () => {
    const { storage, listeners } = registerOnce();
    const context = bindContext(storage);

    const agent: TurnStoppingAgent = {
      session: { header: { id: "s1", cwd: context.cwd } },
      steer: vi.fn(),
    };
    const listener = listeners.get("agent/turn-stopping");
    expect(listener).toBeDefined();
    listener!({ agent, turn: 1, signal: new AbortController().signal });

    expect(storage.hasHookAudit("s1", "Stop")).toBe(true);
    expect(agent.steer).not.toHaveBeenCalled();
  });

  it("session/disposed audits SessionEnd with the session id", () => {
    const { storage, listeners } = registerOnce();
    const context = bindContext(storage);
    storage.saveSessionActiveItemSnapshot(context.id, "s1", [{ itemId: "item-1", identifier: "ACME-1", title: "Release", status: "planned" }]);
    const listener = listeners.get("session/disposed");
    expect(listener).toBeDefined();
    listener!({ id: "s1" });

    expect(storage.hasHookAudit("s1", "SessionEnd")).toBe(true);
    expect(storage.getSessionActiveItemSnapshot(context.id, "s1")).toBeNull();
  });
});
