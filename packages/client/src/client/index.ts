import { createElement } from 'react'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { Panel, type PanelInjectFace } from './Panel.js'
import { mountAmbientRemote } from './mount.js'

// The shell.overlay seat is declared by the host's ui-layout package, which is
// not part of this package's type closure; mirror its declaration so the
// registration below type-checks (identical merge when both are loaded).
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** Frame-wide floating layer (additive list slot); entries order among themselves. */
    'shell.overlay': { kind: 'list'; scope: 'root' }
  }
}

/**
 * Required services: the overlay slots seat plus the Typert Client Remote
 * capability (`ctx.remote`) the panel's live face is wired through.
 */
export const inject = ['slots', 'remote'] as const

/**
 * Client plugin body: mount the generated `@ambient/dsh-plugin` remote
 * contribution for this fiber (its disposer unmounts it on shutdown) and
 * register the ambient panel into the shell.overlay floating layer (additive
 * list slot, declared by ui-layout).
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext) {
  registerPanel(ctx)
  // Mount the remote contribution exactly once, scoped to the fiber; the
  // $mount disposer unmounts the ambientPanel namespace on teardown.
  ctx.effect(async () => {
    const unmount = await mountAmbientRemote(ctx)
    return unmount
  })
}

/**
 * Inject a shell.overlay contribution that registers the ambient panel the
 * moment the overlay layer is declared. The panel receives an inject face that
 * mirrors `ctx.remote.ambientPanel` from the mounted contribution. The
 * namespace is absent until `$mount` resolves (and gone again after unmount),
 * so every face method is null-safe: instead of throwing on a missing
 * namespace, it resolves to the RemoteResult error envelope.
 * @param ctx - client root context.
 */
export function registerPanel(ctx: ClientContext): void {
  const face: PanelInjectFace = {
    listBoundProjects: () =>
      ctx.remote.ambientPanel?.listBoundProjects() ??
      Promise.resolve({ ok: false, error: new Error('ambientPanel namespace not mounted') }),
    summary: (projectContextId) =>
      ctx.remote.ambientPanel?.summary(projectContextId) ??
      Promise.resolve({ ok: false, error: new Error('ambientPanel namespace not mounted') }),
    setStatus: (projectContextId, itemId, status) =>
      ctx.remote.ambientPanel?.setStatus(projectContextId, itemId, status) ??
      Promise.resolve({ ok: false, error: new Error('ambientPanel namespace not mounted') }),
    retryBatch: (projectContextId, batchId) => ctx.remote.ambientPanel?.retryBatch(projectContextId, batchId) ?? Promise.resolve(),
  }
  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register({ name: 'shell.overlay', id: 'ambient' }, () => createElement(Panel, { inject: face })),
  )
}
