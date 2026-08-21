import type { EventCoordinator } from "@ambient/plane";
import type { Storage } from "@ambient/storage";
import type { Context } from "@deepseek-ai/cordis";
import type { Config } from "./config.js";

export class OutboxWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<number> | null = null;

  constructor(
    private readonly storage: Storage,
    private readonly coordinator: EventCoordinator,
  ) {}

  async processOnce(): Promise<number> {
    if (this.running) return this.running;
    const run = this.runOnce();
    this.running = run;
    try {
      return await run;
    } finally {
      if (this.running === run) this.running = null;
    }
  }

  private async runOnce(): Promise<number> {
    const [batch] = this.storage.claimPendingBatches(1);
    if (!batch) return 0;

    const claimToken = batch.claimToken;
    const heartbeatMs = Math.max(1, Math.floor(this.storage.getLeaseMs() / 3));
    let claimLost = false;

    const heartbeat = setInterval(() => {
      if (!claimToken || !this.storage.renewBatchLease(batch.id, claimToken)) {
        claimLost = true;
      }
    }, heartbeatMs);

    const assertClaim = (): void => {
      if (claimLost) throw new Error("Outbox batch claim lost");
    };

    try {
      await this.coordinator.syncBatch(batch, claimToken, assertClaim);
    } catch (error) {
      this.storage.setBatchStatus(batch.id, "failed", String(error), claimToken);
    } finally {
      clearInterval(heartbeat);
    }
    return 1;
  }

  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.processOnce().catch(() => undefined);
    }, intervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.running) await this.running;
  }
}

export function registerWorker(ctx: Context, storage: Storage, coordinator: EventCoordinator, config: Config): void {
  ctx.effect(() => {
    const worker = new OutboxWorker(storage, coordinator);
    worker.start(config.pollIntervalMs);
    return () => {
      void worker.stop();
    };
  }, "ambient: outbox-worker");
}
