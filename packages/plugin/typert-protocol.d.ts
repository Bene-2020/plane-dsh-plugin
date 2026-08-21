/**
 * Ambient declaration stub for `@deepseek-ai/dsh-typert-protocol`, used ONLY
 * by the Typert host-face analyzer (via the `paths` mapping in
 * tsconfig.host.json).
 *
 * The shipped generator recognizes `Remote` / `TypertRemoteService` only when
 * their declarations resolve to a registered workspace package or to an
 * ambient `declare module '@deepseek-ai/dsh-typert-protocol'` (see
 * isTypeMetaSymbol in the generator). This repo consumes the published
 * protocol package (resolves into the pnpm store, outside any registered
 * package root), so this script-level ambient module gives the analyzer the
 * declarations it needs to recognize the gateway's @Remote surface.
 *
 * Runtime resolution is untouched: the plugin's own tsconfig has no `paths`,
 * so `import ... from '@deepseek-ai/dsh-typert-protocol'` still resolves to
 * the real published package (also what tsdown bundles). This file is never
 * emitted or shipped.
 */
declare module '@deepseek-ai/dsh-typert-protocol' {
  import type { Context } from '@deepseek-ai/cordis'

  /** Minimal shape the analyzer validates against (constructor super(ctx, serviceKey)). */
  export class TypertRemoteService {
    constructor(ctx: Context, serviceKey: string, options?: { readonly namespace?: string })
  }

  /** Decorator factory marking one Remote invocation. */
  export function Remote(exportName?: string): unknown

  /** Decorator factory marking a Context-scoped Remote invocation. */
  export function RemoteScope(contextKey: string, exportName?: string): unknown

  /** Explicit Gateway binding used by the analyzer as an alternative to TypertRemoteService. */
  export function bindTypertRemote(
    service: object,
    serviceKey: string,
    options?: { readonly namespace?: string },
  ): unknown

  /** Lookup/context maps inspected by the analyzer for reference-passed parameters. */
  export interface TypertLookup<Host, Wire> {}
  export interface TypertLookupMap {}
  export interface TypertContextMap {}
}
