// Window model pure functions (plan §6.2.3.1 / §6.2.3.2): the upper table renders a contiguous
// run of raw history rows assembled from graph.load blocks. A block carries the raw cursor span it
// consumed, so the window edges stay exact even when the search filter hides rows.

/** Raw rows one graph.load block consumes (mirrors the host GIT_HISTORY_MAX_LIMIT). */
export const BLOCK_ROWS = 200

/** Raw-row ceiling of one window: compared against the cursor span, never the visible rows. */
export const CAP_ROWS = 1000

/**
 * One loaded block.
 * @typedef {object} WindowBlock
 * @property {number} start raw cursor of the block's first row
 * @property {number} raw raw rows the block consumed
 * @property {Array<{sha: string, parents: string[], refs?: string[]}>} commits visible rows (search-filtered)
 */

/**
 * Raw cursor of the window's first row.
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @returns {number}
 */
export function windowStartOf(blocks) {
  return blocks.length === 0 ? 0 : blocks[0].start
}

/**
 * Raw cursor just past the window's last row.
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @returns {number}
 */
export function windowEndOf(blocks) {
  if (blocks.length === 0) {
    return 0
  }
  const last = blocks[blocks.length - 1]
  return last.start + last.raw
}

/**
 * Raw-row span of the window (windowEnd - windowStart).
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @returns {number}
 */
export function spanOf(blocks) {
  return windowEndOf(blocks) - windowStartOf(blocks)
}

/**
 * Cursor the next older block starts at.
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @returns {number}
 */
export function nextAppendCursor(blocks) {
  return windowEndOf(blocks)
}

/**
 * Cursor the next newer block starts at (one block back, clamped at the newest row).
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @returns {number}
 */
export function nextPrependCursor(blocks) {
  return Math.max(0, windowStartOf(blocks) - BLOCK_ROWS)
}

/**
 * Whether the window can grow towards newer rows (it no longer starts at the newest row).
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @returns {boolean}
 */
export function canPrepend(blocks) {
  return windowStartOf(blocks) > 0
}

/**
 * Append one older block; over CAP drops whole head blocks (top clipping) until the span fits.
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @param {WindowBlock} block older block to append
 * @returns {{blocks: WindowBlock[], dropped: Array<Array<object>>}} new window plus the dropped
 *   blocks' commits (top clipping order; empty when nothing was dropped)
 */
export function appendBlock(blocks, block) {
  const next = [...blocks, block]
  const dropped = []
  while (spanOf(next) > CAP_ROWS && next.length > 1) {
    dropped.push(next.shift().commits)
  }
  return { blocks: next, dropped }
}

/**
 * Prepend one newer block; over CAP drops whole tail blocks (bottom clipping). The surviving
 * prefix is unchanged, so the window prefix seed stays valid.
 * @param {WindowBlock[]} blocks window blocks in newest→oldest order
 * @param {WindowBlock} block newer block to prepend
 * @returns {{blocks: WindowBlock[], dropped: Array<Array<object>>}} new window plus the dropped
 *   blocks' commits (bottom clipping order; empty when nothing was dropped)
 */
export function prependBlock(blocks, block) {
  const next = [block, ...blocks]
  const dropped = []
  while (spanOf(next) > CAP_ROWS && next.length > 1) {
    dropped.push(next.pop().commits)
  }
  return { blocks: next, dropped }
}
