import type { Context } from "@deepseek-ai/cordis";
import type { Storage } from "@ambient/storage";

/**
 * Structural view of the agent handed to `agent/turn-stopping` listeners,
 * mirroring the host's real `Agent` type (see context.ts). `steer` is part of
 * the projection only to keep the payload honest — the listener must NEVER
 * call it.
 */
interface TurnStoppingAgent {
  session: { header: { id: string | number; cwd?: string } };
  steer: (...args: unknown[]) => unknown;
}

/** Payload of the `agent/turn-stopping` event (serial). */
interface TurnStoppingPayload {
  agent: TurnStoppingAgent;
  turn: number;
  signal: AbortSignal;
}

/** `session/disposed` is emitted with the Session object. */
interface DisposedSession {
  id: string | number;
}

declare module "@deepseek-ai/cordis" {
  interface Events {
    "agent/turn-stopping"(payload: TurnStoppingPayload): void;
    "session/disposed"(session: DisposedSession): void;
  }
}

/**
 * Register the audit listeners that record hook lifecycle events into the
 * storage layer: `Stop` on every turn stop (with the capture-decision state)
 * and `SessionEnd` when a session is disposed (see development-plan.md E3).
 */
export function registerAuditHooks(ctx: Context, storage: Storage): void {
  ctx.on("agent/turn-stopping", ({ agent, turn }) => {
    const sessionId = String(agent.session.header.id);
    const cwd = agent.session.header.cwd;
    const context = cwd ? storage.getContextByCwd(cwd) : null;
    const captureDecisionRecorded =
      context && context.autoCaptureEnabled
        ? storage.didRecordProjectEvents(context.id, sessionId, String(turn)) ||
          storage.didAcknowledgeNoProjectEvents(context.id, sessionId, String(turn))
        : null;
    storage.auditHook({
      eventName: "Stop",
      sessionId,
      turnId: String(turn),
      ended: true,
      captureDecisionRecorded,
    });
    // NEVER call agent.steer() here — this listener only records the audit.
  });

  ctx.on("session/disposed", (session) => {
    const sessionId = String(session.id);
    storage.auditHook({ eventName: "SessionEnd", sessionId, ended: true });
    storage.clearSessionActiveItemSnapshots(sessionId);
  });
}

export default registerAuditHooks;
