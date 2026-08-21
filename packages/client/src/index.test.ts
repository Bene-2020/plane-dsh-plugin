import { describe, expect, it } from 'vitest'
import { apply, name } from './index.js'

describe('client node-half entry', () => {
  it('carries the ambient client package name the cordis loader resolves', () => {
    expect(name).toBe('@deepseek-ai/dsh-client-ambient')
  })

  it('provides a no-op host-side apply (the browser half lives under src/client/)', () => {
    expect(apply()).toBeUndefined()
  })
})
