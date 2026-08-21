import type { Context } from "@deepseek-ai/cordis";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import { buildAdditionalContext, buildTurnAdditionalContext, diffActiveItemSnapshots } from "@ambient/core";
import type { ActiveItemSnapshot } from "@ambient/core";
import type { Storage } from "@ambient/storage";

/**
 * Structural view of the agent handed to `agent/pre-step` listeners,
 * mirroring the host's real `Agent` type (see context.ts).
 */
interface PreStepAgent {
  session: { header: { id: string | number; cwd?: string } };
}

/** Payload of the `agent/pre-step` event (waterfall; every step of every turn). */
interface PreStepPayload {
  agent: PreStepAgent;
  messages: UserMessage[];
  turn: number;
  step: number;
  signal: AbortSignal;
}

/** Waterfall decision returned by `next()` (see migration-plan.md §4.2.2). */
type PreStepDecision = { kind: "reject" } | { kind: "enter"; messages: UserMessage[] };

declare module "@deepseek-ai/cordis" {
  interface Events {
    "agent/pre-step"(payload: PreStepPayload, next: () => Promise<PreStepDecision>): Promise<PreStepDecision>;
  }
}

/**
 * Inject the per-turn context (active items + capture rules) on the first step
 * of each turn, deduplicating per session: `agent/pre-step` fires once per
 * step, so a `lastInjectedTurn` map keyed by session id gates re-injection on
 * later steps of the same turn (see development-plan.md E2, migration-plan.md
 * §4.2.2).
 */
export function registerPreStepInjection(ctx: Context, storage: Storage): void {
  const injectedTurns = new Map<string, number>();

  ctx.on("agent/pre-step", async (payload, next) => {
    const decision = await next();
    if (decision.kind !== "enter") return decision;
    const sessionId = String(payload.agent.session.header.id);
    const turn = payload.turn;
    const lastTurn = injectedTurns.get(sessionId);
    if (lastTurn === turn) return decision;
    const cwd = payload.agent.session.header.cwd;
    const context = cwd ? storage.getContextByCwd(cwd) : null;
    const activeItems: ActiveItemSnapshot[] = context
      ? storage.listCachedItems(context.id).map((item) => ({
          itemId: item.id,
          identifier: item.identifier,
          title: item.title,
          status: item.status ?? "captured",
          parentId: item.parentId,
          kind: item.kind,
          updatedAt: item.updatedAt,
        }))
      : [];
    const bindingPreference = !context && cwd ? storage.getBindingPreference(cwd) : null;
    injectedTurns.set(sessionId, turn);

    if (context) {
      if (!context.autoCaptureEnabled) return decision;
      const previousSnapshot = storage.getSessionActiveItemSnapshot(context.id, sessionId);
      const activeItemChanges = diffActiveItemSnapshots(previousSnapshot, activeItems);
      storage.saveSessionActiveItemSnapshot(context.id, sessionId, activeItems);
      const text = buildTurnAdditionalContext({ sessionId, turnId: String(turn), context, activeItemChanges, activeItems });
      const injected = createUserMessage({
        content: [{ type: "text", text }],
        source: { kind: "plugin", plugin: "ambient-project" },
      });
      return { kind: "enter", messages: [...decision.messages, injected] };
    }

    // A permanent refusal is intentionally silent on every UserPromptSubmit.
    // A temporary deferral is also quiet after the first onboarding turn; the
    // visible conversation and tool instructions retain the branch semantics.
    if (bindingPreference || lastTurn !== undefined) return decision;
    const text = buildAdditionalContext({
      eventName: "UserPromptSubmit",
      sessionId,
      turnId: String(turn),
      context,
      currentCwd: cwd,
      onboardingPhase: "first_user_prompt",
      activeItems,
    });
    const injected = createUserMessage({
      content: [{ type: "text", text }],
      source: { kind: "plugin", plugin: "ambient-project" },
    });
    return { kind: "enter", messages: [...decision.messages, injected] };
  });
}

export default registerPreStepInjection;
