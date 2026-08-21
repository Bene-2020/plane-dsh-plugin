/**
 * Client-local re-export of the P1b generated host remote artifact
 * (`@ambient/dsh-plugin/remote`, built from packages/plugin/src/remote.ts).
 *
 * The panel fiber mounts exactly this contribution via `ctx.remote.$mount`,
 * which registers the `ambientPanel` namespace (listBoundProjects / summary /
 * context-scoped writes) as live RPC into the client context.
 */
import ambientRemote from '@ambient/dsh-plugin/remote'

export default ambientRemote
