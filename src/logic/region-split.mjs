// Region-split pure functions (DP-20261209-02 §6.2.3 item 1): the lower region's share of the two
// stacked regions. The share is a ratio, not a pixel height, so the split survives window resizes
// the way the old fixed 3:1 flex split did; both regions keep a pixel floor that the drag and the
// arrow keys clamp against.

/** Default lower-region share (the old .upper 3 : .lower 1 flex split). */
export const DEFAULT_LOWER_SHARE = 0.25

/** Minimum height either region keeps while dragging (px). */
export const MIN_REGION_PX = 96

/** Lowest share the state accepts (the regions never fully collapse through the splitter). */
export const MIN_SHARE = 0.1

/** Highest share the state accepts. */
export const MAX_SHARE = 0.9

/** Arrow-key step expressed in pixels of region height (px). */
export const KEY_STEP_PX = 16

/**
 * Valid share for the state and storage: a non-finite value falls back to the default, everything
 * else is clamped into [MIN_SHARE, MAX_SHARE].
 * @param {number} share candidate share
 * @returns {number}
 */
export function clampShare(share) {
  if (!Number.isFinite(share)) {
    return DEFAULT_LOWER_SHARE
  }
  return Math.min(MAX_SHARE, Math.max(MIN_SHARE, share))
}

/**
 * Share produced by a pointer drag: the lower region grows when the pointer moves up (deltaY < 0)
 * and shrinks when it moves down, clamped so neither region drops below its floor. No measurable
 * stack (both regions at 0) keeps the default; a stack shorter than two floors cannot satisfy both
 * floors, so it takes the middle share.
 * @param {{startLowerPx: number, startUpperPx: number, deltaY: number, minPx?: number}} geometry
 *   region heights when the gesture started and the pointer's vertical movement (px)
 * @returns {number}
 */
export function shareFromDrag({ startLowerPx, startUpperPx, deltaY, minPx = MIN_REGION_PX }) {
  const total = startLowerPx + startUpperPx
  if (!(total > 0)) {
    return DEFAULT_LOWER_SHARE
  }
  if (total < 2 * minPx) {
    return clampShare(0.5)
  }
  const lower = Math.min(total - minPx, Math.max(minPx, startLowerPx - deltaY))
  return clampShare(lower / total)
}

/**
 * Share produced by one arrow-key press: a fixed pixel step converted to a share of the measured
 * stack. Without a measured stack the share keeps its value (still clamped).
 * @param {{share: number, direction: number, totalPx: number, stepPx?: number}} geometry
 *   current share, -1 (ArrowDown, lower shrinks) or +1 (ArrowUp, lower grows), measured stack
 * @returns {number}
 */
export function shareAfterStep({ share, direction, totalPx, stepPx = KEY_STEP_PX }) {
  if (!Number.isFinite(totalPx) || totalPx <= 0) {
    return clampShare(share)
  }
  return clampShare(share + (direction * stepPx) / totalPx)
}
