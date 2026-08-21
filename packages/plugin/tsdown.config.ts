import { defineConfig } from 'tsdown'
import { typertPlugin } from '@deepseek-ai/dsh-typert-generator/tsdown'

/**
 * Bundle the host package and run Typert generation for the AmbientPanel
 * gateway. Package mode emits only this package's face artifacts into lib/:
 * `typert.host.{js,d.ts}` and `typert.remote-client.{js,d.ts}`.
 *
 * The host bundle must be self-contained: a DSH profile cannot resolve
 * `@ambient/*` (workspace packages, unpublished), `@makeplane/*` (unpublished
 * fork of the Plane SDK) or their transitive runtime deps (`axios`, `zod`,
 * `form-data`, `follow-redirects`, …), so they are force-bundled via
 * `deps.alwaysBundle` (tsdown 0.22's rename of the deprecated `noExternal`).
 * `neverBundle: true` keeps every other bare npm import external — notably all
 * `@deepseek-ai/*` (DSH provides them, including dev deps like dsh-llm that
 * tsdown would otherwise inline) — and `node:` builtins stay external by
 * platform. `onlyImport` fails the build if any non-@deepseek-ai bare import
 * still leaks into the emitted chunk.
 */
export default defineConfig({
  entry: ['lib/types/index.js'],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  plugins: [typertPlugin({ mode: 'package', faces: ['host'] })],
  deps: {
    // Externalize every bare npm import, then bundle everything except the
    // DSH platform (@deepseek-ai/*) and node builtins (which the resolver
    // never sees as node_modules deps).
    neverBundle: true,
    alwaysBundle: (id: string) =>
      !id.startsWith('@deepseek-ai/') &&
      !id.startsWith('node:') &&
      !id.startsWith('\0') &&
      !id.startsWith('data:'),
    // Guard: node builtins are always allowed; only @deepseek-ai/* may appear
    // as an external bare import in the output.
    onlyImport: [/^@deepseek-ai\//],
  },
})
