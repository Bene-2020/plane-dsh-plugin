/**
 * Screen edge the ambient panel can dock to after a drag.
 */
export type DockEdge = 'left' | 'right' | 'top' | 'bottom'

/** Collapsed ball side length in px. */
export const BALL_SIZE = 56

/** Distance kept between the panel/ball and the viewport edge, in px. */
export const DOCK_GAP = 24

/** Expanded shell width in px. */
export const PANEL_WIDTH = 360

/** A top-left anchor in viewport coordinates. */
export interface Point {
  left: number
  top: number
}

/**
 * Clamp `value` into `[min, max]`. Tolerates a degenerate range where
 * `min > max` by returning `min` (the range collapses to the single point).
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Snap the ball's top-left position so the ball sits flush against `edge`
 * with `DOCK_GAP` inset, its cross-axis center at the pointer, and the full
 * `BALL_SIZE` square clamped on-screen.
 */
export function snapBallPosition(
  edge: DockEdge,
  pointerX: number,
  pointerY: number,
  viewportWidth: number,
  viewportHeight: number,
): Point {
  const crossTop = clamp(pointerY - BALL_SIZE / 2, DOCK_GAP, viewportHeight - BALL_SIZE - DOCK_GAP)
  const crossLeft = clamp(pointerX - BALL_SIZE / 2, DOCK_GAP, viewportWidth - BALL_SIZE - DOCK_GAP)
  switch (edge) {
    case 'left':
      return { left: DOCK_GAP, top: crossTop }
    case 'right':
      return { left: viewportWidth - DOCK_GAP - BALL_SIZE, top: crossTop }
    case 'top':
      return { left: crossLeft, top: DOCK_GAP }
    case 'bottom':
      return { left: crossLeft, top: viewportHeight - DOCK_GAP - BALL_SIZE }
  }
}

/**
 * Inline style fragment for the expanded shell, anchored to the same edge as
 * the ball and clamped so the shell stays on-screen. Without a docked edge or
 * ball position (pre-drag), falls back to the bottom-right default.
 */
export function resolveShellPlacement(
  edge: DockEdge | null,
  ball: Point | null,
  viewportWidth: number,
  viewportHeight: number,
): { left?: number; top?: number; right?: number; bottom?: number } {
  if (edge === null || ball === null) return { right: DOCK_GAP, bottom: DOCK_GAP }
  const maxTop = viewportHeight - DOCK_GAP - Math.floor(viewportHeight * 0.7)
  const maxLeft = viewportWidth - DOCK_GAP - PANEL_WIDTH
  switch (edge) {
    case 'left':
      return { left: DOCK_GAP, top: clamp(ball.top, DOCK_GAP, maxTop) }
    case 'right':
      return { right: DOCK_GAP, top: clamp(ball.top, DOCK_GAP, maxTop) }
    case 'top':
      return { top: DOCK_GAP, left: clamp(ball.left, DOCK_GAP, maxLeft) }
    case 'bottom':
      return { bottom: DOCK_GAP, left: clamp(ball.left, DOCK_GAP, maxLeft) }
  }
}

/**
 * Compute the nearest screen edge for a point (e.g. the pointer position at
 * drag end). Ties prefer `'left'`, then `'top'`, then `'right'`.
 *
 * @param x - point x in viewport coordinates.
 * @param y - point y in viewport coordinates.
 * @param viewportWidth - viewport width in px.
 * @param viewportHeight - viewport height in px.
 * @returns the closest edge.
 */
export function computeDockedEdge(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
): DockEdge {
  const distLeft = x
  const distRight = viewportWidth - x
  const distTop = y
  const distBottom = viewportHeight - y
  const min = Math.min(distLeft, distRight, distTop, distBottom)

  if (distLeft === min) return 'left'
  if (distTop === min) return 'top'
  if (distRight === min) return 'right'
  return 'bottom'
}
