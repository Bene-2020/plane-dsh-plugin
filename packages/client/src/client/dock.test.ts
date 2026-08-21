import { describe, expect, it } from 'vitest'
import { BALL_SIZE, DOCK_GAP, PANEL_WIDTH, computeDockedEdge, resolveShellPlacement, snapBallPosition } from './dock.js'

describe('computeDockedEdge', () => {
  it('returns the nearest screen edge (left/right/top/bottom)', () => {
    // x=0 sits exactly on the left edge, so 'left' dominates (0px away).
    expect(computeDockedEdge(0, 0, 1000, 800)).toBe('left')
    // x=999 is 1px from the right edge; y=400 is 400px from top and bottom.
    expect(computeDockedEdge(999, 400, 1000, 800)).toBe('right')
    // y=1 is 1px from the top edge; x=500 is 500px from left and right.
    expect(computeDockedEdge(500, 1, 1000, 800)).toBe('top')
    // y=799 is 1px from the bottom edge.
    expect(computeDockedEdge(500, 799, 1000, 800)).toBe('bottom')
  })

  it('only ever returns one of the four docked edges', () => {
    const edges = ['left', 'right', 'top', 'bottom'] as const
    expect(edges).toContain(computeDockedEdge(0, 0, 1000, 800))
    expect(edges).toContain(computeDockedEdge(999, 400, 1000, 800))
    expect(edges).toContain(computeDockedEdge(500, 1, 1000, 800))
    expect(edges).toContain(computeDockedEdge(500, 799, 1000, 800))
  })
})

describe('snapBallPosition', () => {
  it("snaps to the left edge with the cross-axis center at the pointer", () => {
    // top = clamp(400 - 28, 24, 800 - 56 - 24) = 372
    expect(snapBallPosition('left', 500, 400, 1000, 800)).toEqual({ left: DOCK_GAP, top: 400 - BALL_SIZE / 2 })
  })

  it('snaps to the right edge with the ball flush against the gap', () => {
    // left = 1000 - 24 - 56 = 920; top = 372
    expect(snapBallPosition('right', 500, 400, 1000, 800)).toEqual({
      left: 1000 - DOCK_GAP - BALL_SIZE,
      top: 400 - BALL_SIZE / 2,
    })
  })

  it('snaps to the top edge with the cross-axis center at the pointer', () => {
    // left = clamp(500 - 28, 24, 1000 - 56 - 24) = 472; top = 24
    expect(snapBallPosition('top', 500, 400, 1000, 800)).toEqual({ left: 500 - BALL_SIZE / 2, top: DOCK_GAP })
  })

  it('snaps to the bottom edge with the ball flush against the gap', () => {
    // left = 472; top = 800 - 24 - 56 = 720
    expect(snapBallPosition('bottom', 500, 400, 1000, 800)).toEqual({ left: 500 - BALL_SIZE / 2, top: 800 - DOCK_GAP - BALL_SIZE })
  })

  it('clamps the ball fully on-screen when the pointer is above the docked row', () => {
    expect(snapBallPosition('left', 500, 0, 1000, 800)).toEqual({ left: DOCK_GAP, top: DOCK_GAP })
  })

  it('clamps the ball fully on-screen when the pointer is below the docked row', () => {
    expect(snapBallPosition('left', 500, 900, 1000, 800)).toEqual({ left: DOCK_GAP, top: 800 - DOCK_GAP - BALL_SIZE })
  })

  it('clamps the cross-axis position on a tiny viewport where min > max', () => {
    // viewportHeight 50 < BALL_SIZE + 2*DOCK_GAP makes the clamp range
    // degenerate; the helper still returns a sane, in-viewport position.
    expect(snapBallPosition('left', 500, 100, 1000, 50)).toEqual({ left: DOCK_GAP, top: DOCK_GAP })
    // Same on the top edge with a narrow viewport.
    expect(snapBallPosition('top', 0, 100, 50, 800)).toEqual({ left: DOCK_GAP, top: DOCK_GAP })
  })
})

describe('resolveShellPlacement', () => {
  it('falls back to the bottom-right default when there is no docked edge or ball position', () => {
    expect(resolveShellPlacement(null, null, 1000, 800)).toEqual({ right: DOCK_GAP, bottom: DOCK_GAP })
    expect(resolveShellPlacement('left', null, 1000, 800)).toEqual({ right: DOCK_GAP, bottom: DOCK_GAP })
    expect(resolveShellPlacement(null, { left: 24, top: 24 }, 1000, 800)).toEqual({ right: DOCK_GAP, bottom: DOCK_GAP })
  })

  it('anchors the shell to the left edge, clamped within the 70%-height band', () => {
    // maxTop = 800 - 24 - floor(560) = 216 → clamp(400, 24, 216) = 216
    expect(resolveShellPlacement('left', { left: 24, top: 400 }, 1000, 800)).toEqual({ left: DOCK_GAP, top: 216 })
  })

  it('anchors the shell to the right edge', () => {
    expect(resolveShellPlacement('right', { left: 920, top: 100 }, 1000, 800)).toEqual({ right: DOCK_GAP, top: 100 })
  })

  it('anchors the shell to the top edge', () => {
    expect(resolveShellPlacement('top', { left: 500, top: 24 }, 1000, 800)).toEqual({ top: DOCK_GAP, left: 500 })
  })

  it('anchors the shell to the bottom edge', () => {
    expect(resolveShellPlacement('bottom', { left: 500, top: 720 }, 1000, 800)).toEqual({ bottom: DOCK_GAP, left: 500 })
  })

  it('clamps the shell top so it stays within the 70%-height band', () => {
    expect(resolveShellPlacement('left', { left: 24, top: 10 }, 1000, 800)).toEqual({ left: DOCK_GAP, top: DOCK_GAP })
    expect(resolveShellPlacement('left', { left: 24, top: 900 }, 1000, 800)).toEqual({ left: DOCK_GAP, top: 216 })
  })

  it('clamps the shell left so it stays on-screen', () => {
    // maxLeft = 1000 - 24 - 360 = 616
    expect(resolveShellPlacement('bottom', { left: 0, top: 720 }, 1000, 800)).toEqual({ bottom: DOCK_GAP, left: DOCK_GAP })
    expect(resolveShellPlacement('bottom', { left: 900, top: 720 }, 1000, 800)).toEqual({ bottom: DOCK_GAP, left: 616 })
  })

  it('handles a tiny viewport where the clamp range is degenerate (min > max)', () => {
    // maxTop = 50 - 24 - floor(35) = -9 → clamp returns min (24).
    expect(resolveShellPlacement('left', { left: 24, top: 50 }, 200, 50)).toEqual({ left: DOCK_GAP, top: DOCK_GAP })
  })
})
