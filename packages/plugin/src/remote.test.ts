import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import { remoteMethods, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import { EventCoordinator, FakePlaneAdapter, type PlaneItem } from "@ambient/plane";
import { Storage } from "@ambient/storage";
import {
  AmbientPanelGateway,
  buildPanelSummary,
  changeItemStatus,
  listBoundProjects,
  retryOutboxBatch,
} from "./remote.js";

const TMP_ROOT = join(fileURLToPath(new URL("../../..", import.meta.url)), ".tmp");

interface PanelDeps {
  storage: Storage;
  coordinator: EventCoordinator;
}

/**
 * Minimal mock of the Cordis context shape the `Service` base class needs:
 * its constructor registers the instance through `ctx.reflect.provide(...)`.
 */
function mockCtx(): Context {
  return {
    reflect: { provide: () => () => {} },
  } as unknown as Context;
}

describe("Typert remote gateway (P1a)", () => {
  const createdDirs: string[] = [];

  beforeAll(() => {
    mkdirSync(TMP_ROOT, { recursive: true });
  });

  afterEach(() => {
    for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function setup(): { deps: PanelDeps; storage: Storage; coordinator: EventCoordinator; plane: FakePlaneAdapter; contextId: string } {
    const storage = new Storage(":memory:");
    const plane = new FakePlaneAdapter();
    const coordinator = new EventCoordinator(storage, plane);
    const cwd = mkdtempSync(join(TMP_ROOT, "remote-"));
    createdDirs.push(cwd);
    const context = storage.bindContext({
      cwd,
      planeBaseUrl: "https://api.plane.so",
      workspaceSlug: "demo-workspace",
      planeProjectId: "demo-project",
    });
    const deps: PanelDeps = { storage, coordinator };
    return { deps, storage, coordinator, plane, contextId: context.id };
  }

  async function seedItem(plane: FakePlaneAdapter, storage: Storage, contextId: string): Promise<PlaneItem> {
    const context = storage.getContext(contextId);
    if (!context) throw new Error("fixture: project context not bound");
    const item = await plane.createItem(context, {
      title: "Remote gateway test item",
      description: "Seeded by the P1a remote test fixture",
      kind: "task",
      status: "captured",
      sourceEventId: "remote-test-seed-1",
    });
    storage.cacheItem(contextId, item);
    return item;
  }

  it("buildPanelSummary resolves context, items, projectCounts, sources, failures", async () => {
    const { deps, storage, plane, contextId } = setup();
    const item = await seedItem(plane, storage, contextId);

    const summary = await buildPanelSummary(deps, contextId);

    expect(summary.context.id).toBe(contextId);
    expect(summary.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: item.id })]));
    expect(summary.projectCounts).toBeTypeOf("object");
    expect(summary.projectCounts).not.toBeNull();
    expect(summary.projectCounts!.total).toBe(1);
    expect(summary.projectCounts!.byStatus).toMatchObject({ captured: 1, planned: 0, in_progress: 0, done: 0 });
    expect(Array.isArray(summary.sources)).toBe(true);
    expect(Array.isArray(summary.failures)).toBe(true);
  });

  it("changeItemStatus resolves the updated item with the requested status", async () => {
    const { deps, storage, plane, contextId } = setup();
    const item = await seedItem(plane, storage, contextId);

    const updated = await changeItemStatus(deps, contextId, item.id, "done");

    expect(updated.id).toBe(item.id);
    expect(updated.status).toBe("done");
    expect(storage.getCachedItem(item.id)?.status).toBe("done");
  });

  it("retryOutboxBatch delegates to storage.retryBatch and rejects for an unknown batch", async () => {
    const { deps, storage, contextId } = setup();

    expect(typeof retryOutboxBatch).toBe("function");

    const spy = vi.spyOn(storage, "retryBatch").mockImplementation(() => {});
    expect(() => retryOutboxBatch({ storage }, contextId, "batch_1")).not.toThrow();
    expect(spy).toHaveBeenCalledWith("batch_1", contextId);
    spy.mockRestore();

    await expect(Promise.resolve().then(() => retryOutboxBatch({ storage }, contextId, "batch_999"))).rejects.toThrow(/outbox batch not found/i);
  });

  it("lists bound contexts with stable ids and local context labels", () => {
    const storage = new Storage(":memory:");
    const first = storage.bindContext({ cwd: "/workspace/frontend", planeBaseUrl: "https://api.plane.so", workspaceSlug: "team-a", planeProjectId: "p1", planeProjectName: "Product Studio" });
    const second = storage.bindContext({ cwd: "/workspace/backend", planeBaseUrl: "https://api.plane.so", workspaceSlug: "team-b", planeProjectId: "p2", planeProjectName: "Product Studio" });

    expect(listBoundProjects({ storage })).toEqual([
      expect.objectContaining({ projectContextId: first.id, name: "Product Studio", workspaceSlug: "team-a", localContext: "frontend" }),
      expect.objectContaining({ projectContextId: second.id, name: "Product Studio", workspaceSlug: "team-b", localContext: "backend" }),
    ]);
  });

  it("rejects writes when the item belongs to another project context", async () => {
    const { deps, storage, plane, contextId } = setup();
    const other = storage.bindContext({ cwd: "/workspace/other", planeBaseUrl: "https://api.plane.so", workspaceSlug: "demo-workspace", planeProjectId: "other-project" });
    const item = await seedItem(plane, storage, contextId);
    storage.enqueueBatch({ projectContextId: contextId, sessionId: "session", turnId: "turn", events: [{ type: "task", title: "task", summary: "summary", sourceExcerpt: "source", userDirected: false }] });

    await expect(changeItemStatus(deps, other.id, item.id, "done")).rejects.toThrow(/does not belong/);
    await expect(Promise.resolve().then(() => retryOutboxBatch({ storage }, other.id, "batch_1"))).rejects.toThrow(/does not belong/i);
  });

  it("AmbientPanelGateway extends TypertRemoteService and exposes project/list/summary/write Remote methods", () => {
    const { deps } = setup();

    const gateway = new AmbientPanelGateway(mockCtx(), deps);

    expect(gateway).toBeInstanceOf(TypertRemoteService);
    const names = remoteMethods(gateway).map((marker) => marker.method);
    expect(names).toEqual(expect.arrayContaining(["listBoundProjects", "summary", "setStatus", "retryBatch"]));
  });
});
