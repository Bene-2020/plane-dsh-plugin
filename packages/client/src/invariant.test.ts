import { describe, expect, it } from 'vitest'
import { apply, name } from './invariant.js'

describe('client invariant companion', () => {
  it('carries the invariant companion name registered by the package skeleton', () => {
    expect(name).toBe('dsh-client-ambient-invariant')
  })

  it('provides a no-op apply placeholder until real invariant wiring lands (M5)', () => {
    expect(apply()).toBeUndefined()
  })
})
