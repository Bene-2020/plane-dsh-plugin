import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import { Storage } from "@ambient/storage";
import type { Config } from "./config.js";
import { openStorage, registerStorage, resolveDbPath } from "./db.js";

const TMP_ROOT = join(process.cwd(), ".tmp");

let tempDir: string | undefined;

beforeAll(() => {
  mkdirSync(TMP_ROOT, { recursive: true });
});

afterEach(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

function minimalConfig(dbPath: string): Config {
  return {
    dbPath,
    planeBaseUrl: "https://api.plane.so",
    workspaceSlug: "acme",
    planeMode: "sdk",
    pollIntervalMs: 5000,
    autoCaptureDefault: true,
  };
}

describe("db wiring", () => {
  it("openStorage returns a Storage over a WAL sqlite file and cleans up on close", () => {
    tempDir = mkdtempSync(join(TMP_ROOT, "db-test-"));
    const dbPath = join(tempDir, "ambient.sqlite");

    const storage = openStorage(minimalConfig(dbPath));
    try {
      expect(storage).toBeInstanceOf(Storage);
      expect(existsSync(dbPath)).toBe(true);
    } finally {
      storage.close();
    }

    // A clean WAL close must remove the companion -wal and -shm files.
    expect(existsSync(`${dbPath}-wal`)).toBe(false);
    expect(existsSync(`${dbPath}-shm`)).toBe(false);
  });

  it("registerStorage registers a disposer through ctx.effect('ambient: storage')", () => {
    let disposer: (() => void) | undefined;
    const effect = vi.fn((fn: () => () => void) => {
      disposer = fn();
      return disposer;
    });
    const mockCtx = { effect } as unknown as Context;

    registerStorage(mockCtx, minimalConfig(":memory:"));

    expect(effect).toHaveBeenCalledTimes(1);
    expect(effect).toHaveBeenCalledWith(expect.any(Function), "ambient: storage");
    expect(typeof disposer).toBe("function");
    expect(() => disposer!()).not.toThrow();
  });
});

describe("resolveDbPath and openStorage path handling", () => {
  it('resolveDbPath("~") expands to the home directory', () => {
    expect(resolveDbPath("~")).toBe(homedir());
  });

  it('resolveDbPath("~/a/b.sqlite") joins the home directory', () => {
    expect(resolveDbPath("~/a/b.sqlite")).toBe(join(homedir(), "a/b.sqlite"));
  });

  it("resolveDbPath leaves absolute paths unchanged", () => {
    expect(resolveDbPath("/abs/a.sqlite")).toBe("/abs/a.sqlite");
  });

  it("resolveDbPath leaves relative paths unchanged", () => {
    expect(resolveDbPath("rel/a.sqlite")).toBe("rel/a.sqlite");
  });

  it("openStorage creates a missing parent directory tree", () => {
    tempDir = mkdtempSync(join(TMP_ROOT, "db-nested-"));
    const dbPath = join(tempDir, "nested", "sub", "ambient.sqlite");

    const storage = openStorage(minimalConfig(dbPath));
    try {
      expect(existsSync(dbPath)).toBe(true);
    } finally {
      storage.close();
    }
  });
});
