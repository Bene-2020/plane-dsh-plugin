import type { Context } from "@deepseek-ai/cordis";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import { buildAdditionalContext } from "@ambient/core";
import type { ActiveItemSnapshot } from "@ambient/core";
import type { Storage } from "@ambient/storage";

/**
 * Structural view of the agent handed to `agent/session-start` listeners.
 * The host's `@deepseek-ai/dsh-agent` package declares the real `Agent` type;
 * the plugin keeps a minimal projection so the listener typechecks standalone.
 */
interface SessionAgent {
  session: { header: { id: string | number; cwd?: string } };
  inject(message: UserMessage): void;
}

/** Payload of the `agent/session-start` event (emit). */
interface SessionStartPayload {
  agent: SessionAgent;
  source: string;
}

declare module "@deepseek-ai/cordis" {
  interface Events {
    "agent/session-start"(payload: SessionStartPayload): void;
  }
}

export function registerContextInjection(ctx: Context, storage: Storage): void {
  ctx.on("agent/session-start", ({ agent, source }) => {
    const cwd = agent.session.header.cwd;
    const sessionId = String(agent.session.header.id);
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
    const onboardingPhase = context ? undefined : bindingPreference ? "permanently_declined" : "session_start";
    const text = buildAdditionalContext({
      eventName: "SessionStart",
      sessionId,
      context,
      currentCwd: cwd,
      onboardingPhase,
      activeItems,
    });
    if (context) storage.saveSessionActiveItemSnapshot(context.id, sessionId, activeItems);
    agent.inject(
      createUserMessage({
        content: [{ type: "text", text }],
        source: { kind: "plugin", plugin: "ambient-project", form: "notice", summary: "Ambient Project Layer 绑定引导" },
      }),
    );
  });
}

export default registerContextInjection;
