import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import { Storage } from "@ambient/storage";
import registerContextInjection from "./context.js";

const TMP_ROOT = join(fileURLToPath(new URL("../../..", import.meta.url)), ".tmp");

interface FakeAgent {
  session: { header: { id: string; cwd?: string } };
  inject: ReturnType<typeof vi.fn>;
}

interface SessionStartPayload {
  agent: FakeAgent;
  source: string;
}

describe("registerContextInjection", () => {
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
    emit: (payload: SessionStartPayload) => void;
  } {
    const storage = new Storage(":memory:");
    let listener: (payload: SessionStartPayload) => void = () => {};
    const ctx = {
      on: vi.fn((_event: string, fn: (payload: SessionStartPayload) => void) => {
        listener = fn;
      }),
    };
    registerContextInjection(ctx as unknown as Context, storage);
    return { storage, ctx, emit: (payload) => listener(payload) };
  }

  function textOf(message: UserMessage): string {
    const block = message.content[0];
    if (!block || block.type !== "text") return "";
    return block.text;
  }

  it("registers an agent/session-start listener", () => {
    const { ctx } = registerOnce();
    expect(ctx.on).toHaveBeenCalledTimes(1);
    expect(ctx.on).toHaveBeenCalledWith("agent/session-start", expect.any(Function));
  });

  it("injects an unbound-context plugin message when the session cwd has no Plane project", () => {
    const { emit } = registerOnce();
    const agent: FakeAgent = {
      session: { header: { id: "session-1", cwd: "/nonexistent-cwd" } },
      inject: vi.fn(),
    };

    emit({ agent, source: "startup" });

    expect(agent.inject).toHaveBeenCalledTimes(1);
    const message = agent.inject.mock.calls[0]![0] as UserMessage;
    expect(message.role).toBe("user");
    expect(message.source).toMatchObject({ kind: "plugin", plugin: "ambient-project" });
    expect(textOf(message)).toContain("no Plane project is bound");
  });

  it("injects bound project context with automatic capture enabled", () => {
    const { storage, emit } = registerOnce();
    const cwd = mkdtempSync(join(TMP_ROOT, "context-"));
    createdDirs.push(cwd);
    storage.bindContext(
      { cwd, workspaceSlug: "acme", planeProjectId: "proj-1", planeBaseUrl: "https://api.plane.so" },
      false,
    );
    const context = storage.getContextByCwd(cwd)!;
    storage.cacheItem(context.id, { id: "item-1", identifier: "ACME-1", title: "Release", status: "planned", updatedAt: "2026-08-21T00:00:00.000Z" }, true);

    const agent: FakeAgent = {
      session: { header: { id: "session-1", cwd } },
      inject: vi.fn(),
    };
    emit({ agent, source: "startup" });

    expect(agent.inject).toHaveBeenCalledTimes(1);
    const message = agent.inject.mock.calls[0]![0] as UserMessage;
    const text = textOf(message);
    expect(text).toContain("Project context:");
    expect(text).toContain("Automatic capture: enabled");
    expect(text).toContain("ACME-1 | item-1 | Release | planned");
    expect(storage.getSessionActiveItemSnapshot(context.id, "session-1")).toEqual([
      { itemId: "item-1", identifier: "ACME-1", title: "Release", status: "planned", updatedAt: "2026-08-21T00:00:00.000Z" },
    ]);
  });
});
