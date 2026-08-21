import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { mountAmbientRemote } from './mount.js'
// The client-local re-export of the P1b generated host remote artifact
// (packages/plugin/lib/typert.remote-client.js, `@ambient/dsh-plugin/remote`).
import remoteContribution from './remote.js'

describe('mountAmbientRemote', () => {
  it('mounts the generated ambient remote contribution once and returns a disposer', async () => {
    const disposer = vi.fn()
    const $mount = vi.fn<(...args: unknown[]) => Promise<() => void>>(async () => disposer)
    // `ctx.remote` is the Typert client Remote capability; the fiber calls
    // `ctx.remote.$mount(contribution)` per the P4 live-RPC wiring recipe.
    const ctx = { remote: { $mount } } as unknown as Context

    const result = await mountAmbientRemote(ctx)

    // The generated contribution is mounted exactly once, and it is the
    // `./remote` contribution (package + descriptors) the client imports.
    expect($mount).toHaveBeenCalledTimes(1)
    expect($mount).toHaveBeenCalledWith(remoteContribution)

    const contribution = $mount.mock.calls[0]?.[0] as
      | { package: string; descriptors: readonly unknown[] }
      | undefined
    expect(contribution).toBeDefined()
    expect(contribution!.package).toBe('@ambient/dsh-plugin')
    expect(Array.isArray(contribution!.descriptors)).toBe(true)

    // `$mount` resolves to a disposer; mountAmbientRemote hands it through.
    expect(typeof result).toBe('function')
  })
})
