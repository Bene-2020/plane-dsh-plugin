/**
 * tsdown config for @deepseek-ai/dsh-client-ambient: the node half
 * (lib/index.js + lib/invariant.js) and the browser client bundle
 * (lib/client.js) in one build.
 *
 * Mirrors the dsh harness clientBundle preset (packages/client/tsdown.client.ts
 * in the harness checkout) in the places that matter for loading:
 *
 * - The browser half is a classic-script bundle: its output registers the
 *   factory with `window.__ModuleLoader__.load` (banner/footer) and resolves
 *   every shared platform module through the injected require instead of
 *   inlining them (`external` = react, @deepseek-ai/cordis, the dsh client
 *   platform packages, `@deepseek-ai/dsh-client-runtime/client`).
 * - Everything else inlines: the generated `@ambient/dsh-plugin/remote`
 *   contribution and its zod codecs carry no shared runtime identity, so
 *   bundling them is the point (noExternal forces it past tsdown's
 *   auto-externalization of package deps).
 * - `./Panel.module.css` is compiled through a virtual-id plugin: the class
 *   map is hashed per file and the css text auto-injects a
 *   <style data-plugin-css> tag at factory execution (the dsh loader removes
 *   plugin-owned tags on unload).
 *
 * The node half bundles the typed src entries directly (this package has no
 * tsc emit step; `noEmit: true` in its tsconfig), producing the ESM
 * lib/index.js and lib/invariant.js the exports map points at.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, dirname, resolve as resolvePath } from 'node:path'
import { defineConfig, type UserConfig } from 'tsdown'

const PLUGIN_ID = '@deepseek-ai/dsh-client-ambient'

/**
 * Browser platform modules the shell seeds into the frozen module table; the
 * bundle must import these, never inline them (react peers come from the shell,
 * dsh platform packages from the module table).
 */
const CLIENT_EXTERNALS: readonly string[] = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-runtime/client',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-web-react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-attachment',
  '@deepseek-ai/dsh-client-schema-form',
]

/**
 * Virtual-id wrapper keeping module CSS away from tsdown's own css pipeline
 * (which requires @tsdown/css). The suffix matters: tsdown's guard matches ids
 * ending in `.css`, so the virtual id must not.
 */
const CSS_VIRTUAL_PREFIX = '\0dsh-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'

/**
 * Stable per-file hash for one local class name -> emitted global name.
 *
 * The emitted name must be a VALID CSS identifier: hex digests may start with
 * a digit, and a class selector like `.71aee4a1_ball` is invalid CSS, so the
 * browser silently drops the rule. Prefixing with `_` guarantees the selector
 * starts with a non-digit (`_<hash>_<local>`), and the local part itself is
 * guaranteed to start with a letter/underscore by the rewrite regex below.
 */
function hashClass(fileId: string, local: string): string {
  return '_' + createHash('sha1').update(`${fileId}:${local}`).digest('hex').slice(0, 8) + '_' + local
}

/** Compile `.module.css` imports into a hashed class map + injected <style>. */
const cssModulesPlugin = {
  name: 'dsh-css-modules-inline',
  resolveId(source: string, importer: string | undefined) {
    if (!source.endsWith('.module.css')) return null
    const abs = importer !== undefined ? resolvePath(dirname(importer), source) : source
    return CSS_VIRTUAL_PREFIX + abs + CSS_VIRTUAL_SUFFIX
  },
  async load(virtualId: string) {
    if (!virtualId.startsWith(CSS_VIRTUAL_PREFIX)) return null
    const fileId = virtualId.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
    // The virtual id otherwise hides the physical stylesheet from Rolldown's
    // watch graph.
    ;(this as { addWatchFile?: (id: string) => void }).addWatchFile?.(fileId)
    const source = await readFile(fileId, 'utf8')
    const locals = new Set<string>()
    // This stylesheet is a flat set of class selectors (no url(), no
    // @media, no decimal dots), so rewriting every `.ident` is safe.
    const rewritten = source.replace(/\.[_a-zA-Z][_a-zA-Z0-9-]*/g, (match) => {
      const local = match.slice(1)
      locals.add(local)
      return '.' + hashClass(fileId, local)
    })
    const classMap: Record<string, string> = {}
    for (const local of locals) classMap[local] = hashClass(fileId, local)
    const tagId = `${PLUGIN_ID}/${basename(fileId)}`
    // One <style data-plugin-css> per module file; idempotent under
    // re-evaluation.
    return [
      `const css = ${JSON.stringify(rewritten)};`,
      `const tagId = ${JSON.stringify(tagId)};`,
      `if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css="' + tagId + '"]') === null) {`,
      `  const tag = document.createElement('style');`,
      `  tag.dataset.plugin = ${JSON.stringify(PLUGIN_ID)};`,
      `  tag.dataset.pluginCss = tagId;`,
      `  tag.textContent = css;`,
      `  document.head.appendChild(tag);`,
      `}`,
      `export default ${JSON.stringify(classMap)};`,
    ].join('\n')
  },
}

/** Node half: ESM entries consumed by the host Loader and the exports map. */
const node: UserConfig = {
  name: PLUGIN_ID,
  entry: { index: 'src/index.ts', invariant: 'src/invariant.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
}

/** Browser half: the classic-script client bundle served as lib/client.js. */
const client: UserConfig = {
  name: `${PLUGIN_ID}/client`,
  entry: { client: 'src/client/index.ts' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  // Types ship from lib/types (tsc); dts here would wrap the banner/footer.
  dts: false,
  // clean must stay off — a default clean would wipe the node-half output.
  clean: false,
  external: [...CLIENT_EXTERNALS],
  // Browser bundles inline node-idiom deps (zod probes process.env.NODE_ENV);
  // the substitutions keep a dev build on dev-branch semantics.
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env.MODE': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env': JSON.stringify({ MODE: process.env.NODE_ENV ?? 'production' }),
  },
  // Anything not in the loader module table must inline (generated /remote
  // contribution, zod): a require() the table cannot answer is a runtime throw.
  noExternal: (id: string) => (CLIENT_EXTERNALS.includes(id) ? undefined : true),
  plugins: [cssModulesPlugin],
  outputOptions: {
    // The registry serves exactly lib/client.js.
    entryFileNames: 'client.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
    footer: 'return module.exports; } });',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
}

export default defineConfig([node, client])
