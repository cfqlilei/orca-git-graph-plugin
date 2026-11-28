// Column autofit pure functions (revamp plan §6.2.3 double-press column fit, REQ-006).
// The host exposes no pointer/drag events (F-01), so column fitting is a double-press on a small
// header handle: two presses on the same handle within the pairing window toggle the column
// between its content-driven width and the preset default.

/** Double-press pairing window (ms; two presses on the same handle within it count as one double). */
export const DOUBLE_PRESS_MS = 400

/** Autofit width cap (px). */
export const AUTOFIT_MAX_PX = 420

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
 * @returns {number} min(longest content width + padding, cap); 0 when no row carries content
 *   (the caller keeps the preset default, TC-005-3)
 */
export function autofitWidth(rows, colId) {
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
  return Math.min(AUTOFIT_MAX_PX, maxUnits * 7 + AUTOFIT_PADDING_PX)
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
