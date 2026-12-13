// Upper-region table column metrics and datetime formatting (revamp plan §6.2.3 column system):
// pure functions so node --test covers them directly (TC-002 / TC-004). The component layer
// consumes these constants; it never invents widths of its own.

/** Global fallback minimum width (px) for columns without a dedicated minimum. */
export const MIN_COL_PX = 48

/** Column ids carrying a dedicated minimum width. */
export const COL_IDS = ['refs', 'message', 'author', 'datetime', 'sha', 'changes']

/**
 * Per-column shrink floors (px): how far a column may compress before its content clips further
 * (REQ-001, revamp 2). Columns shrink to these floors instead of holding content lower bounds, so
 * the table never overflows the panel horizontally.
 */
export const MIN_WIDTHS = { refs: 48, message: 72, author: 40, datetime: 88, sha: 48, changes: 40 }

/**
 * Graph column shrink floor (px): the graph column may compress below its lane content width and
 * scrolls its content horizontally instead; this is the floor its drag handle and keyboard steps
 * clamp to (20261201 graph column narrow/scroll plan).
 */
export const GRAPH_MIN_PX = 24

/**
 * Graph column floor at a given content width: the floor never exceeds the content itself, so a
 * near-empty page (one lane, narrow tier) keeps its own width. The drag handle and the rendered
 * width both read this one function: two expressions would let the drag commit a width the render
 * then lifts back (the override would be unreachable).
 * @param {number} contentWidth lane content width (px)
 * @returns {number} floor (px)
 */
export function graphWidthFloorOf(contentWidth) {
  return Math.min(GRAPH_MIN_PX, contentWidth)
}

/**
 * Base fixed widths (px) sized to the real content each column shows:
 * datetime 118 fits 'yyyy/mm/dd hh:mm' (16 chars), refs 150 holds two badges, author 96 holds a
 * three-character CJK name with margin, sha 72 a 7-digit short code.
 */
export const BASE_WIDTHS = { refs: 150, author: 96, datetime: 118, sha: 72, changes: 120 }

export function fitTableWidths(available, widths, dragging) {
  const fitted = { ...widths }
  const gap = 6
  let overflow = Object.values(fitted).reduce((sum, width) => sum + (width ?? MIN_WIDTHS.message) + gap, -gap) - available
  for (const col of ['sha', 'author', 'datetime']) {
    if (overflow <= 0) return fitted
    if (col !== dragging && fitted[col] !== undefined) {
      overflow -= fitted[col] + gap
      delete fitted[col]
    }
  }
  if (overflow > 0 && fitted.changes !== undefined) {
    overflow -= fitted.changes - MIN_WIDTHS.changes
    fitted.changes = MIN_WIDTHS.changes
  }
  for (const col of ['message', 'graph', 'refs', dragging]) {
    if (overflow <= 0) break
    if (fitted[col] == null) continue
    const min = col === 'graph' ? graphWidthFloorOf(fitted.graph) : MIN_WIDTHS[col]
    const shrink = Math.min(overflow, Math.max(0, fitted[col] - min))
    fitted[col] -= shrink
    overflow -= shrink
  }
  return fitted
}

/** Column-width presets (drag-resize replacement, D-009; remembered via atom persist). */
export const WIDTH_PRESETS = { compact: 0.85, normal: 1, wide: 1.25 }

/**
 * Handle-slot width (px): the first-class grid cell inserted after refs / message / datetime /
 * sha in every row skeleton (REQ-001, table redesign). Sized to the ghost Button xs natural width
 * (h-6 px-2 text-xs, 8 + line glyph + 8, rounded) so the header gray line stays close to where
 * the old '│' handle sat.
 */
export const HANDLE_SLOT_PX = 20

/**
 * Approximate per-character width (px) of text-xs content (12px Geist digit/letter upper bound;
 * DP-08 D-202, REQ-003). Single source for the badge budget and the autofit estimate — 7 undershot
 * the real fixed-column text width, so an autofit datetime/sha column clipped its text. A drift
 * only moves the cut point, the Button cell still clips via its own layout.
 */
export const CHAR_PX = 8

/**
 * Status icon size inside a branch badge (px); panel.css `.refs-status-icon svg` mirrors it.
 */
export const REFS_ICON_PX = 12

/**
 * Gap between two status icons inside a branch badge (px); panel.css `.badge-primary` gap
 * mirrors it.
 */
export const REFS_ICON_GAP_PX = 3

/**
 * Badge budget at a given effective column width, in width units (REQ-001, DP-07; DP-20261129-09
 * aligns the scale with autofit unitsOf: one unit is CHAR_PX px and CJK counts two units, so the
 * caller passes the current colW('refs') and the truncation limit matches the fitted width).
 * @param {number} widthPx effective refs column width (px)
 */
export function badgeCharBudget(widthPx) {
  return Math.floor(widthPx / CHAR_PX)
}

/**
 * Conservative character cap for the message button text while the column grows (R-104 fix,
 * DP-07; DP-08 D-204 lowers it 80 → 64). Capability ceiling, disclosed: the host Button is
 * whitespace-nowrap shrink-0 (no truncation) and the panel width is unknown at render time in
 * grow mode, so a message longer than the panel's leftover width can still push the columns
 * right of their header positions (F-210). 64×8=512px covers conventional ≤72-char subjects'
 * visible body and lowers the overflow odds; the full value stays reachable via the tooltip.
 * The solid fix needs host-side panel-width awareness (tracked in the Orca host issue).
 */
export const MESSAGE_CHAR_MAX = 64

/**
 * Base width × preset scale, rounded and clamped to the column minimum.
 * @param {number} base base width (px)
 * @param {number} scale preset scale factor
 * @param {number} [min] column minimum (px); defaults to the global floor
 */
export function scalePx(base, scale, min = MIN_COL_PX) {
  return Math.max(min, Math.round(base * scale))
}

/**
 * Strict ISO time → 'yyyy/mm/dd hh:mm' display (REQ-002: the year is always shown).
 * @param {string} iso strict ISO timestamp; non-matching input returns as-is
 */
export function formatDatetime(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  return m ? `${m[1]}/${m[2]}/${m[3]} ${m[4]}:${m[5]}` : iso
}
