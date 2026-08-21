import type { Context } from '@deepseek-ai/cordis'
import ambientRemote from '@ambient/dsh-plugin/remote'

/**
 * Mount the generated `@ambient/dsh-plugin` remote contribution into the
 * caller's fiber. The contribution (package + invocation descriptors) is
 * value-imported from the generated artifact and handed to the Typert Client
 * Remote capability (`ctx.remote.$mount`), which registers the
 * `ambientPanel` namespace services and concrete methods.
 *
 * @param ctx - client root context carrying the `remote` capability.
 * @returns the $mount disposer that unmounts the contribution when invoked.
 */
export async function mountAmbientRemote(ctx: Context): Promise<() => void> {
  return ctx.remote.$mount(ambientRemote)
}
