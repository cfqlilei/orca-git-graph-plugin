// Column autofit pure functions (revamp plan §6.2.3 double-press column fit, REQ-006).
// The host exposes no pointer/drag events (F-01), so column fitting is a double-press on a small
// header handle: two presses on the same handle within the pairing window toggle the column
// between its content-driven width and the preset default.
// DP-08 D-202 (REQ-003): the per-character estimate is single-sourced on table-metrics CHAR_PX —
// the old local 7px constant drifted from the badge budget and undershot real text widths.

import { CHAR_PX } from './table-metrics.mjs'

/** Double-press pairing window (ms; two presses on the same handle within it count as one double). */
export const DOUBLE_PRESS_MS = 400

/** Autofit width cap (px). */
export const AUTOFIT_MAX_PX = 420

/** Maximum column width a pointer drag or an arrow-key press may reach (px). */
export const MAX_COL_PX = 640

/** Arrow-key resize step (px). */
export const RESIZE_KEY_STEP_PX = 8

/** Horizontal padding allowance (px) added to the measured content width. */
export const AUTOFIT_PADDING_PX = 16

/** Width units per character: ASCII counts 1, wider glyphs (CJK and friends) count 2. */
function unitsOf(text) {
  let units = 0
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0xff ? 2 : 1
  }
  return units
}

/**
 * Content-driven autofit width of one column over the current page rows.
 * @param {Array<Record<string, string>>} rows row contents keyed by column id (refs/message/author/datetime/sha)
 * @param {string} colId column id
 * @param {number} [extraPx] fixed pixel allowance beside the text (the refs status icons, REQ-009);
 *   columns without icons keep the default 0, so their width is unchanged
 * @returns {number} min(longest content width + extraPx + padding, cap); 0 when no row carries
 *   content (the caller keeps the preset default, TC-005-3)
 */
export function autofitWidth(rows, colId, extraPx = 0) {
  let maxUnits = 0
  for (const row of rows) {
    const value = row[colId]
    if (typeof value === 'string') {
      const units = unitsOf(value)
      if (units > maxUnits) {
        maxUnits = units
      }
    }
  }
  if (maxUnits === 0) {
    return 0
  }
  return Math.min(AUTOFIT_MAX_PX, maxUnits * CHAR_PX + extraPx + AUTOFIT_PADDING_PX)
}

/**
 * Whether a press pairs with the previous one into a double press (same column, inside the window).
 * @param {{colId: string, time: number} | null} last previous press record (null before the first)
 * @param {number} now current press timestamp (ms)
 * @param {string} colId current press column id
 */
export function isDoubleClick(last, now, colId) {
  if (last === null || last.colId !== colId) {
    return false
  }
  return now - last.time < DOUBLE_PRESS_MS
}

/**
 * Column a resize handle acts on during a fit gesture: the handle on a column's right edge fits
 * that column's LEFT neighbour (DP-20261130-03 REQ-002), so the first column's handle has none.
 * @template {string} T
 * @param {ReadonlyArray<T>} cols visible column ids in render order
 * @param {T} colId column the handle belongs to
 * @returns {T | null}
 */
export function leftColumnOf(cols, colId) {
  const index = cols.indexOf(colId)
  return index > 0 ? cols[index - 1] : null
}

/**
 * Width a resize gesture produces: round(start + delta) clamped to [minPx, MAX_COL_PX].
 * A non-finite delta counts as 0 (a pointer that reports no movement), so the width never
 * collapses into NaN.
 * @param {number} startPx width when the gesture started (px)
 * @param {number} deltaPx pointer movement or keyboard step (px)
 * @param {number} minPx the column's floor (px)
 * @returns {number}
 */
export function resizeWidth(startPx, deltaPx, minPx) {
  const delta = Number.isFinite(deltaPx) ? deltaPx : 0
  return Math.min(MAX_COL_PX, Math.max(minPx, Math.round(startPx + delta)))
}
