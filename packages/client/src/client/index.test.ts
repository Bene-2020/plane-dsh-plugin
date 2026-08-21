import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { apply, registerPanel } from './index.js'
import type { PanelInjectFace } from './Panel.js'

describe('registerPanel', () => {
  it('injects a shell.overlay contribution that registers the ambient panel', () => {
    const slots = { inject: vi.fn(), register: vi.fn() }
    const ctx = { slots } as unknown as ClientContext

    registerPanel(ctx)

    expect(slots.inject).toHaveBeenCalledWith('shell.overlay', expect.any(Function))
    const callback = slots.inject.mock.calls[0]?.[1] as () => unknown
    callback()

    expect(slots.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'shell.overlay', id: 'ambient' }),
      expect.any(Function),
    )
  })

  it('builds an inject face that forwards to ctx.remote.ambientPanel', () => {
    const ambientProjects = vi.fn()
    const ambientSummary = vi.fn()
    const ambientSetStatus = vi.fn()
    const ambientRetryBatch = vi.fn()
    // The inject callback runs register, whose render callback produces the
    // registered element carrying the inject face (P4 live-RPC wiring).
    let rendered: unknown
    const register = vi.fn((_declaration: unknown, render: () => unknown) => {
      rendered = render()
    })
    const slots = { inject: vi.fn((_name: string, callback: () => unknown) => callback()), register }
    const ctx = {
      slots,
      remote: { ambientPanel: { listBoundProjects: ambientProjects, summary: ambientSummary, setStatus: ambientSetStatus, retryBatch: ambientRetryBatch } },
    } as unknown as ClientContext

    registerPanel(ctx)

    const element = rendered as ReturnType<typeof createElement>
    const face = (element as unknown as { props: { inject: PanelInjectFace } }).props.inject
    face.listBoundProjects()
    face.summary('ctx-1')
    face.setStatus('ctx-1', 'item-1', 'done')
    face.retryBatch('ctx-1', 'batch-1')

    expect(ambientProjects).toHaveBeenCalledWith()
    expect(ambientSummary).toHaveBeenCalledWith('ctx-1')
    expect(ambientSetStatus).toHaveBeenCalledWith('ctx-1', 'item-1', 'done')
    expect(ambientRetryBatch).toHaveBeenCalledWith('ctx-1', 'batch-1')
  })
})

describe('apply', () => {
  it('registers the panel and mounts the remote contribution exactly once, handing back its disposer', async () => {
    const disposer = vi.fn()
    const $mount = vi.fn<(...args: unknown[]) => Promise<() => void>>(async () => disposer)
    let effectBody: (() => Promise<unknown>) | undefined
    const ctx = {
      slots: { inject: vi.fn(), register: vi.fn() },
      remote: { $mount },
      effect: (callback: () => Promise<unknown>) => {
        effectBody = callback
      },
    } as unknown as ClientContext

    apply(ctx)

    // The panel registration and the remote mount effect are both wired.
    expect(ctx.slots.inject).toHaveBeenCalledWith('shell.overlay', expect.any(Function))
    expect(typeof effectBody).toBe('function')

    // Running the effect mounts the generated contribution and resolves to the
    // $mount disposer, which unmounts the namespace on fiber teardown.
    const unmount = await effectBody!()
    expect($mount).toHaveBeenCalledTimes(1)
    expect(unmount).toBe(disposer)
  })
})
