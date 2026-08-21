import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const requiredFiles = [
  "package.json",
  "cordis.patch.yml",
  "lib/index.js",
  "lib/client.js",
  "lib/invariant.js",
  "lib/typert.host.js",
  "lib/typert.host.d.ts",
  "lib/typert.remote-client.js",
  "lib/typert.remote-client.d.ts",
  "lib/types/config.d.ts",
  "lib/types/index.d.ts",
  "lib/types/remote.d.ts",
  "lib/types/types.d.ts",
  "lib/types/types.js",
];

const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const patch = readFileSync(join(root, "cordis.patch.yml"), "utf8");
const output = join(root, "lib");
const packEnv = { ...process.env, npm_config_ignore_scripts: "true" };
delete packEnv.npm_config_dry_run;
const forbiddenPathPatterns = [
  [root, "repository absolute path"],
  [/\/Users\//, "/Users/ path"],
  [/[/\\]\.codex[/\\]worktrees[/\\]/, ".codex/worktrees path"],
  ["file://", "file URL"],
];

function assertNoReleasePathLeak(source, file) {
  for (const [pattern, label] of forbiddenPathPatterns) {
    if (typeof pattern === "string" ? source.includes(pattern) : pattern.test(source)) {
      throw new Error(`${label} leaked into ${file}`);
    }
  }
}

for (const file of requiredFiles) {
  if (!existsSync(join(root, file))) {
    throw new Error(`bundle output is incomplete: ${file}`);
  }
}

if (packageJson.name !== "plane-dsh-plugin") {
  throw new Error(`unexpected package name: ${packageJson.name}`);
}
if (!patch.includes("name: plane-dsh-plugin")) {
  throw new Error("cordis.patch.yml does not load the published package");
}

const packageFiles = [];
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) walk(file);
    else packageFiles.push(file);
  }
}
walk(output);

for (const file of packageFiles) {
  if (file.endsWith(".map")) throw new Error(`source map leaked into bundle: ${file}`);
  if (file.endsWith(".js") || file.endsWith(".d.ts")) {
    const source = readFileSync(file, "utf8");
    assertNoReleasePathLeak(source, file);
    if (source.includes("sourceMappingURL")) {
      throw new Error(`sourceMappingURL leaked into bundle: ${file}`);
    }
    if (
      source.includes("@ambient/")
      || source.includes("@deepseek-ai/dsh-client-ambient")
      || source.includes("workspace:")
    ) {
      throw new Error(`development/workspace package identity leaked into ${file}`);
    }
  }
}

const packDir = mkdtempSync(join(tmpdir(), "plane-dsh-plugin-pack-"));
try {
  const packed = spawnSync(
    "pnpm",
    ["pack", "--pack-destination", packDir],
    {
      cwd: root,
      encoding: "utf8",
      env: packEnv,
    },
  );
  if (packed.status !== 0) {
    throw new Error(`pnpm pack failed\n${packed.stdout}\n${packed.stderr}`);
  }

  const archive = readdirSync(packDir).find((file) => file.endsWith(".tgz"));
  if (!archive) throw new Error("pnpm pack did not produce a tarball");
  const archivePath = join(packDir, archive);
  const listing = spawnSync("tar", ["-tzf", archivePath], { encoding: "utf8" });
  if (listing.status !== 0) throw new Error(`could not inspect ${archive}`);
  const entries = listing.stdout.split("\n").filter(Boolean);
  for (const file of requiredFiles) {
    if (!entries.includes(`package/${file}`)) {
      throw new Error(`packed artifact is missing package/${file}`);
    }
  }
  if (entries.some((entry) => entry.includes("/src/") || entry.endsWith(".map"))) {
    throw new Error("source files or maps leaked into packed artifact");
  }

  for (const entry of entries.filter((entry) => !entry.endsWith("/"))) {
    const packedFile = spawnSync("tar", ["-xOf", archivePath, entry], {
      encoding: "utf8",
    });
    if (packedFile.status !== 0) {
      throw new Error(`could not read packed text file ${entry}`);
    }
    assertNoReleasePathLeak(packedFile.stdout, entry);
    if (packedFile.stdout.includes("sourceMappingURL")) {
      throw new Error(`sourceMappingURL leaked into packed artifact: ${entry}`);
    }
  }

  const packedManifest = spawnSync("tar", ["-xOf", archivePath, "package/package.json"], {
    encoding: "utf8",
  });
  if (packedManifest.status !== 0) throw new Error("could not read packed package.json");
  if (packedManifest.stdout.includes("workspace:")) {
    throw new Error("workspace dependency leaked into packed package.json");
  }
  const packedJson = JSON.parse(packedManifest.stdout);
  if (packedJson.name !== "plane-dsh-plugin" || packedJson.private) {
    throw new Error("packed manifest is not publishable plane-dsh-plugin");
  }
  if (packedJson.publishConfig?.access !== "public") {
    throw new Error("packed manifest is not configured for public npm access");
  }
  if (packedJson.scripts?.prepare) {
    throw new Error("packed manifest must not rebuild from source during consumer install");
  }

  console.log(`pack contract ok: ${archive}`);
  console.log(`packed entries: ${entries.length}`);
} finally {
  rmSync(packDir, { recursive: true, force: true });
}
