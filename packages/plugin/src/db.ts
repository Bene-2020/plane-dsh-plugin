import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Storage } from "@ambient/storage";
import type { Context } from "@deepseek-ai/cordis";
import type { Config } from "./config.js";

/** Expand a leading "~" to the current user's home directory; other paths pass through unchanged. */
export function resolveDbPath(raw: string): string {
  if (raw === "~") return homedir();
  if (raw.startsWith("~/")) return join(homedir(), raw.slice(2));
  return raw;
}

export function openStorage(config: Config): Storage {
  const dbPath = resolveDbPath(config.dbPath);
  mkdirSync(dirname(dbPath), { recursive: true });
  return new Storage(dbPath);
}

export function registerStorage(ctx: Context, config: Config): void {
  ctx.effect(() => {
    const storage = openStorage(config);
    return () => storage.close();
  }, "ambient: storage");
}
