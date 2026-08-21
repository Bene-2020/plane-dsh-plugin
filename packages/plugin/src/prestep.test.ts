import { describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import { Storage } from "@ambient/storage";
import { registerPreStepInjection } from "./prestep.js";

/**
 * Minimal projection of the agent handed to `agent/pre-step` listeners,
 * mirroring the host's real `Agent` type (see context.ts).
 */
interface PreStepAgent {
  session: { header: { id: string | number; cwd?: string } };
}

/** Waterfall decision returned by `next()` (see migration-plan.md §4.2.2). */
type PreStepDecision = { kind: "reject" } | { kind: "enter"; messages: UserMessage[] };

/** Payload of the `agent/pre-step` event. */
interface PreStepPayload {
  agent: PreStepAgent;
  messages: UserMessage[];
  turn: number;
  step: number;
  signal: AbortSignal;
}

type PreStepListener = (
  payload: PreStepPayload,
  next: () => Promise<PreStepDecision>,
) => Promise<PreStepDecision>;

describe("registerPreStepInjection", () => {
  /** Unbound agent: cwd has no Plane project, so onboarding-phase context applies. */
  const agent: PreStepAgent = { session: { header: { id: "session-1", cwd: "/nonexistent-cwd" } } };
  const signal = new AbortController().signal;
  const next = async (): Promise<PreStepDecision> => ({ kind: "enter", messages: [] });

  function registerOnce(): {
    storage: Storage;
    ctx: { on: ReturnType<typeof vi.fn> };
    listener: PreStepListener;
  } {
    const storage = new Storage(":memory:");
    let listener: PreStepListener = async () => ({ kind: "enter", messages: [] });
    const ctx = {
      on: vi.fn((_event: string, fn: PreStepListener) => {
        listener = fn;
      }),
    };
    registerPreStepInjection(ctx as unknown as Context, storage);
    return { storage, ctx, listener };
  }

  function textOf(message: UserMessage): string {
    const block = message.content[0];
    if (!block || block.type !== "text") return "";
    return block.text;
  }

  it("registers an agent/pre-step listener", () => {
    const { ctx } = registerOnce();
    expect(ctx.on).toHaveBeenCalledTimes(1);
    expect(ctx.on).toHaveBeenCalledWith("agent/pre-step", expect.any(Function));
  });

  it("appends the injected message on the first step of the first turn (turn 1, step 1)", async () => {
    const { listener } = registerOnce();
    const decision = await listener({ agent, messages: [], turn: 1, step: 1, signal }, next);
    expect(decision.kind).toBe("enter");
    if (decision.kind !== "enter") return;
    expect(decision.messages).toHaveLength(1);
    const message = decision.messages[0]!;
    expect(message.source).toMatchObject({ kind: "plugin", plugin: "ambient-project" });
    expect(textOf(message)).toContain("first user prompt");
  });

  it("does not inject again on a later step of the same turn (turn 1, step 2)", async () => {
    const { listener } = registerOnce();
    await listener({ agent, messages: [], turn: 1, step: 1, signal }, next);
    const decision = await listener({ agent, messages: [], turn: 1, step: 2, signal }, next);
    expect(decision.kind).toBe("enter");
    if (decision.kind !== "enter") return;
    expect(decision.messages).toHaveLength(0);
  });

  it("keeps later unbound turns quiet after the first onboarding turn", async () => {
    const { listener } = registerOnce();
    await listener({ agent, messages: [], turn: 1, step: 1, signal }, next);
    const decision = await listener({ agent, messages: [], turn: 2, step: 1, signal }, next);
    expect(decision.kind).toBe("enter");
    if (decision.kind !== "enter") return;
    expect(decision.messages).toHaveLength(0);
  });

  it("injects a light envelope for bound turns and appends added, updated, and removed deltas", async () => {
    const { storage, listener } = registerOnce();
    const context = storage.bindContext({ cwd: "/bound/work", workspaceSlug: "acme", planeProjectId: "proj-1", planeBaseUrl: "https://api.plane.so" });
    storage.cacheItem(context.id, { id: "item-1", identifier: "ACME-1", title: "Release", status: "planned", updatedAt: "2026-08-21T00:00:00.000Z" }, true);
    storage.saveSessionActiveItemSnapshot(context.id, "session-1", [{ itemId: "item-1", identifier: "ACME-1", title: "Release", status: "planned", updatedAt: "2026-08-21T00:00:00.000Z" }]);
    const boundAgent: PreStepAgent = { session: { header: { id: "session-1", cwd: context.cwd } } };

    const first = await listener({ agent: boundAgent, messages: [], turn: 1, step: 1, signal }, next);
    expect(first.kind).toBe("enter");
    if (first.kind !== "enter") return;
    expect(first.messages).toHaveLength(1);
    expect(textOf(first.messages[0]!)).toContain("projectContextId=project_1; sessionId=session-1; turnId=1");
    expect(textOf(first.messages[0]!)).not.toContain("Active Plane item changes");

    const sameTurn = await listener({ agent: boundAgent, messages: [], turn: 1, step: 2, signal }, next);
    expect(sameTurn.kind).toBe("enter");
    if (sameTurn.kind !== "enter") return;
    expect(sameTurn.messages).toHaveLength(0);

    storage.cacheItem(context.id, { id: "item-1", identifier: "ACME-1", title: "Release v2", status: "in_progress", updatedAt: "2026-08-21T00:01:00.000Z" }, true);
    storage.cacheItem(context.id, { id: "item-2", identifier: "ACME-2", title: "Fix login", status: "captured" }, true);
    const updated = await listener({ agent: boundAgent, messages: [], turn: 2, step: 1, signal }, next);
    expect(updated.kind).toBe("enter");
    if (updated.kind !== "enter") return;
    const updatedText = textOf(updated.messages[0]!);
    expect(updatedText).toContain("updated | ACME-1 | item-1 | Release v2 | in_progress");
    expect(updatedText).toContain("added | ACME-2 | item-2 | Fix login | captured");

    storage.markCacheArchived("item-2");
    const removed = await listener({ agent: boundAgent, messages: [], turn: 3, step: 1, signal }, next);
    expect(removed.kind).toBe("enter");
    if (removed.kind !== "enter") return;
    expect(textOf(removed.messages[0]!)).toContain("removed | ACME-2 | item-2 | Fix login | captured");
    expect(storage.getSessionActiveItemSnapshot(context.id, "session-1")).toEqual([
      { itemId: "item-1", identifier: "ACME-1", title: "Release v2", status: "in_progress", updatedAt: "2026-08-21T00:01:00.000Z" },
    ]);
    storage.close();
  });

  it("does not inject or update snapshots for a bound context with automatic capture disabled", async () => {
    const { storage, listener } = registerOnce();
    const context = storage.bindContext({ cwd: "/bound/disabled", workspaceSlug: "acme", planeProjectId: "proj-1", planeBaseUrl: "https://api.plane.so", autoCaptureEnabled: false });
    storage.cacheItem(context.id, { id: "item-1", identifier: "ACME-1", title: "Release", status: "planned" }, true);
    const boundAgent: PreStepAgent = { session: { header: { id: "disabled-session", cwd: context.cwd } } };

    const decision = await listener({ agent: boundAgent, messages: [], turn: 1, step: 1, signal }, next);
    expect(decision.kind).toBe("enter");
    if (decision.kind !== "enter") return;
    expect(decision.messages).toHaveLength(0);
    expect(storage.getSessionActiveItemSnapshot(context.id, "disabled-session")).toBeNull();
    storage.close();
  });

  it("keeps later unbound turns and permanent refusals silent", async () => {
    const { storage, listener } = registerOnce();
    const first = await listener({ agent, messages: [], turn: 1, step: 1, signal }, next);
    expect(first.kind).toBe("enter");
    const later = await listener({ agent, messages: [], turn: 2, step: 1, signal }, next);
    expect(later.kind).toBe("enter");
    if (later.kind !== "enter") return;
    expect(later.messages).toHaveLength(0);

    const declinedCwd = "/permanently-declined";
    storage.declineBinding(declinedCwd);
    const declinedAgent: PreStepAgent = { session: { header: { id: "declined-session", cwd: declinedCwd } } };
    const declined = await listener({ agent: declinedAgent, messages: [], turn: 1, step: 1, signal }, next);
    expect(declined.kind).toBe("enter");
    if (declined.kind !== "enter") return;
    expect(declined.messages).toHaveLength(0);
    const declinedLater = await listener({ agent: declinedAgent, messages: [], turn: 2, step: 1, signal }, next);
    expect(declinedLater.kind).toBe("enter");
    if (declinedLater.kind !== "enter") return;
    expect(declinedLater.messages).toHaveLength(0);
    storage.close();
  });
});
