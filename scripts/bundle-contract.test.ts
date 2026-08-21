import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const patch = readFileSync(join(root, "cordis.patch.yml"), "utf8");
const releaseRoot = join(root, "lib");
const forbiddenPathPatterns: readonly [string | RegExp, string][] = [
  [root, "repository absolute path"],
  [/\/Users\//, "/Users/ path"],
  [/[/\\]\.codex[/\\]worktrees[/\\]/, ".codex/worktrees path"],
  ["file://", "file URL"],
];

function releaseTextFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...releaseTextFiles(file));
    else if (entry.isFile() && (file.endsWith(".js") || file.endsWith(".d.ts"))) files.push(file);
  }
  return files;
}

describe("published DSH bundle contract", () => {
  it("uses one publishable package for host and client faces", () => {
    expect(manifest.name).toBe("plane-dsh-plugin");
    expect(manifest.private).not.toBe(true);
    expect(manifest.publishConfig).toEqual({ access: "public" });
    expect(manifest.main).toBe("lib/index.js");
    expect(manifest.exports["./client"]).toBe("./lib/client.js");
    expect(manifest.exports["./typert"].default).toBe("./lib/typert.host.js");
    expect(manifest.exports["./remote"].default).toBe("./lib/typert.remote-client.js");
    expect(manifest.dsh.bundle.patch).toBe("./cordis.patch.yml");
    expect(manifest.dsh.client).toEqual({
      platform: "web",
      inject: [
        "@deepseek-ai/dsh-client-runtime",
        "@deepseek-ai/dsh-client-ui-slots",
      ],
    });
  });

  it("builds before publishing without rebuilding on consumer install", () => {
    expect(manifest.scripts.prepare).toBeUndefined();
    expect(manifest.scripts.prepack).toContain("pnpm run build");
    expect(manifest.scripts.prepublishOnly).toContain("pnpm test");
    expect(manifest.scripts.prepublishOnly).toContain("pnpm run test:coverage");
  });

  it("loads the same package entry for host, Typert, and client discovery", () => {
    const names = [...patch.matchAll(/^\s+name:\s*['\"]?([^'\"\s]+)['\"]?\s*$/gm)].map(
      ([, name]) => name,
    );
    expect(names).toEqual(["plane-dsh-plugin"]);
    expect(patch).toContain("- credentials");
    expect(patch).toContain("- tools");
    expect(patch).not.toContain("@ambient/dsh-plugin");
    expect(patch).not.toContain("@deepseek-ai/dsh-client-ambient");
  });

  it("contains no workspace dependency in any published manifest section", () => {
    for (const section of [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
      "devDependencies",
    ]) {
      for (const [name, version] of Object.entries(manifest[section] ?? {})) {
        expect(version, `${section}.${name}`).not.toMatch(/^workspace:/);
      }
    }
  });

  it("declares the runtime files used by DSH scanners", () => {
    for (const file of [
      "lib/index.js",
      "lib/client.js",
      "lib/typert.host.js",
      "lib/typert.remote-client.js",
      "cordis.patch.yml",
    ]) {
      expect(manifest.files).toContain(file);
    }
  });

  it("contains no source map references in assembled release text", () => {
    expect(existsSync(releaseRoot)).toBe(true);
    const files = releaseTextFiles(releaseRoot);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(readFileSync(file, "utf8"), file).not.toContain("sourceMappingURL");
    }
  });

  it("contains no repository or absolute file paths in assembled release text", () => {
    const files = releaseTextFiles(releaseRoot);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const [pattern, label] of forbiddenPathPatterns) {
        expect(
          typeof pattern === "string" ? source.includes(pattern) : pattern.test(source),
          `${label} in ${file}`,
        ).toBe(false);
      }
    }
  });
});
