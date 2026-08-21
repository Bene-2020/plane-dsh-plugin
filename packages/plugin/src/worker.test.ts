import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import { EventCoordinator, FakePlaneAdapter } from "@ambient/plane";
import { Storage } from "@ambient/storage";
import type { Config } from "./config.js";
import { OutboxWorker, registerWorker } from "./worker.js";

const TMP_ROOT = join(process.cwd(), ".tmp");

function minimalConfig(overrides: Partial<Config> = {}): Config {
  return {
    dbPath: ":memory:",
    planeBaseUrl: "https://api.plane.so",
    workspaceSlug: "acme",
    planeMode: "fake",
    pollIntervalMs: 5000,
    autoCaptureDefault: true,
    ...overrides,
  };
}

describe("OutboxWorker", () => {
  const createdDirs: string[] = [];

  beforeAll(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
  });

  afterEach(() => {
    for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tempCwd(): string {
    const dir = mkdtempSync(join(TMP_ROOT, "worker-"));
    createdDirs.push(dir);
    return dir;
  }

  it("processOnce claims and syncs a pending batch", async () => {
    const storage = new Storage(":memory:");
    const coordinator = new EventCoordinator(storage, new FakePlaneAdapter());

    const context = storage.bindContext(
      { cwd: tempCwd(), planeBaseUrl: "https://api.plane.so", workspaceSlug: "acme", planeProjectId: "proj-1" },
      false,
    );

    storage.enqueueBatch({
      projectContextId: context.id,
      sessionId: "s1",
      turnId: "1",
      events: [{ type: "task", title: "t", summary: "s", sourceExcerpt: "x", userDirected: false }],
    });

    const worker = new OutboxWorker(storage, coordinator);
    const n = await worker.processOnce();

    expect(n).toBe(1);
    expect(storage.listPendingBatches()).toEqual([]);
    expect(storage.listFailedBatches(context.id)).toEqual([]);
  });
});

describe("registerWorker", () => {
  it("registers a periodic worker disposer through ctx.effect('ambient: outbox-worker')", () => {
    const storage = new Storage(":memory:");
    const coordinator = new EventCoordinator(storage, new FakePlaneAdapter());

    let disposer: (() => void) | undefined;
    const effect = vi.fn((fn: () => () => void) => {
      disposer = fn();
      return disposer;
    });
    const mockCtx = { effect } as unknown as Context;

    registerWorker(mockCtx, storage, coordinator, minimalConfig());

    expect(effect).toHaveBeenCalledTimes(1);
    expect(effect).toHaveBeenCalledWith(expect.any(Function), "ambient: outbox-worker");
    expect(typeof disposer).toBe("function");
    expect(() => disposer!()).not.toThrow();
  });
});
