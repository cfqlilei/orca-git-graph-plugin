// SVG scene builder (REQ-002 / REQ-003, plan §6.2.3): pure conversion from the lane glyph lines
// (buildGlyphLines output) into per-row SVG paths and circles at the host's own commit-graph
// geometry (F-007): swimlane 11px, row 24px, 1px solid round-cap stroke, node r=3.5.
// Rules:
// - a node slot draws one vertical through the row (only where its arm mask has that side), its
//   cross-lane side arms from the dot edge to the slot boundary, and its circle; the circle is
//   solid for plain commits, hollow for merge/fork rings and the WIP node
// - a line slot draws the vertical segments its arm mask carries; a single-sided cross-lane arm
//   turns into the vertical with a quarter arc on the row middle line, a double-sided one is the
//   straight horizontal, and a crossed lane that the next row still expects opens with a stub
//   from the crossing line to the row bottom, so a cross-lane edge stays continuous
// - every path and circle of a non-target lane takes the dim opacity when dimExceptLane is set

/** Fixed geometry, single source for the renderer and the tests. */
export const SCENE_GEOMETRY = {
  /** Row height (px); mirrors the table's fixed row height. */
  rowPx: 24,
  /** Solid stroke width (px). */
  strokeWidth: 1,
  /** Node radius (px). */
  nodeRadius: 3.5,
  /** Quarter-arc radius (px) of a cross-lane bend; stays clear of the half slot and row half height. */
  bendRadius: 4,
  /** Opacity of a non-target lane under a refs highlight. */
  dimOpacity: 0.2
}

/** Arm bit positions (mirror lane-layout.mjs ARM_* without importing them into SVG code). */
const ARM_UP = 1
const ARM_DOWN = 2
const ARM_LEFT = 4
const ARM_RIGHT = 8

/** Node glyph classes: hollow ring vs solid dot. */
const RING_CHARS = new Set(['◎', '○'])

/**
 * Build the SVG scene for a glyph line sequence.
 * @param {Array<{kind: string, sha?: string, slots: Array<{char: string, colorIndex: number, mask?: number} | null>}>} lines glyph lines
 * @param {{slotPx: number}} geo lane tier geometry (slot width only; the line width stays 1)
 * @param {{lane: string[], wip: string}} palette resolved theme palette
 * @param {{dimExceptLane?: number}} [opts] refs highlight: every other lane takes dimOpacity
 * @returns {{width: number, height: number, laneCount: number, rows: Array<{y: number,
 *   paths: Array<{d: string, color: string, strokeWidth: number, opacity: number}>,
 *   circles: Array<{cx: number, cy: number, r: number, fill: string | null, stroke: string | null, opacity: number}>}>}}
 */
/**
 * One row's SVG viewBox: the row's own 24px band of the scene's y space.
 *
 * Why per-row offset: the scene emits coordinates in whole-scene space (`row * rowPx`), while the
 * table paints each row in its own <svg height="24">. A fixed `0 0 w 24` viewBox clips every row
 * after the first, leaving the lane column blank from the second commit down.
 * @param {{y: number}} row scene row
 * @param {number} width column width (lane count × slot width + padding)
 * @returns {string} the viewBox attribute value
 */
export function rowViewBox(row, width) {
  return `0 ${row.y} ${width} ${SCENE_GEOMETRY.rowPx}`
}

export function sceneOf(lines, geo, palette, opts = {}) {
  const laneCount = lines.reduce((max, line) => Math.max(max, line.slots.length), 0)
  const rowPx = SCENE_GEOMETRY.rowPx
  const rows = []
  for (let r = 0; r < lines.length; r++) {
    const line = lines[r]
    const y = r * rowPx
    const paths = []
    const circles = []
    for (let lane = 0; lane < line.slots.length; lane++) {
      const slot = line.slots[lane]
      if (slot === null) {
        continue
      }
      const x = lane * geo.slotPx + geo.slotPx / 2
      const color = slot.char === '○' ? palette.wip : laneColor(palette, slot.colorIndex)
      const opacity = dimOpacityOf(lane, opts.dimExceptLane, laneCount)
      const mask = slot.mask ?? 0
      if (isNodeChar(slot.char)) {
        const up = (mask & ARM_UP) !== 0
        const down = (mask & ARM_DOWN) !== 0
        const left = (mask & ARM_LEFT) !== 0
        const right = (mask & ARM_RIGHT) !== 0
        const cy = y + rowPx / 2
        if (up || down) {
          paths.push({
            d: `M ${x} ${up ? y : cy} L ${x} ${down ? y + rowPx : cy}`,
            color,
            strokeWidth: SCENE_GEOMETRY.strokeWidth,
            opacity
          })
        }
        // Cross-lane arms leave the dot edge on the row middle line and stop on the slot boundary
        if (left) {
          paths.push({
            d: `M ${x - SCENE_GEOMETRY.nodeRadius} ${cy} L ${x - geo.slotPx / 2} ${cy}`,
            color,
            strokeWidth: SCENE_GEOMETRY.strokeWidth,
            opacity
          })
        }
        if (right) {
          paths.push({
            d: `M ${x + SCENE_GEOMETRY.nodeRadius} ${cy} L ${x + geo.slotPx / 2} ${cy}`,
            color,
            strokeWidth: SCENE_GEOMETRY.strokeWidth,
            opacity
          })
        }
        const ring = RING_CHARS.has(slot.char)
        circles.push({
          cx: x,
          cy: y + rowPx / 2,
          r: SCENE_GEOMETRY.nodeRadius,
          fill: ring ? null : color,
          stroke: ring ? color : null,
          opacity
        })
        continue
      }
      const up = (mask & ARM_UP) !== 0
      const down = (mask & ARM_DOWN) !== 0
      const left = (mask & ARM_LEFT) !== 0
      const right = (mask & ARM_RIGHT) !== 0
      const bendY = y + rowPx / 2
      if (!left && !right) {
        // Pass-through vertical: one full-row segment, so adjacent rows tile without a seam
        if (up || down) {
          paths.push({ d: `M ${x} ${y} L ${x} ${y + rowPx}`, color, strokeWidth: SCENE_GEOMETRY.strokeWidth, opacity })
        }
        continue
      }
      if (left && right) {
        // Straight horizontal through the slot (a multi-lane shift crossing this lane); a lane that
        // also carries a vertical keeps the full-row segment underneath
        paths.push({
          d: `M ${x - geo.slotPx / 2} ${bendY} L ${x + geo.slotPx / 2} ${bendY}`,
          color,
          strokeWidth: SCENE_GEOMETRY.strokeWidth,
          opacity
        })
        if (up) {
          paths.push({ d: `M ${x} ${y} L ${x} ${y + rowPx}`, color, strokeWidth: SCENE_GEOMETRY.strokeWidth, opacity })
        } else if (continuesBelow(lines[r + 1], lane)) {
          // 2026-12-01: restore the lower stub the removed drawing-row model carried for a crossed
          // lane that is still expected below this row, so the crossing and the lane's own vertical
          // stay continuous across the row boundary
          paths.push({ d: `M ${x} ${bendY} L ${x} ${y + rowPx}`, color, strokeWidth: SCENE_GEOMETRY.strokeWidth, opacity })
        }
        continue
      }
      // Single-sided arm: horizontal, then a quarter arc that turns it down; the arc end is the
      // start of the vertical to the row bottom. A lane that also carries an upward vertical
      // switches to the full-row segment the arc lands on.
      const bendRadius = SCENE_GEOMETRY.bendRadius
      const arc = left
        ? `M ${x - geo.slotPx / 2} ${bendY} L ${x - bendRadius} ${bendY} A ${bendRadius} ${bendRadius} 0 0 1 ${x} ${bendY + bendRadius}`
        : `M ${x + geo.slotPx / 2} ${bendY} L ${x + bendRadius} ${bendY} A ${bendRadius} ${bendRadius} 0 0 0 ${x} ${bendY + bendRadius}`
      paths.push({
        d: up ? arc : `${arc} L ${x} ${y + rowPx}`,
        color,
        strokeWidth: SCENE_GEOMETRY.strokeWidth,
        opacity
      })
      if (up) {
        paths.push({ d: `M ${x} ${y} L ${x} ${y + rowPx}`, color, strokeWidth: SCENE_GEOMETRY.strokeWidth, opacity })
      }
    }
    rows.push({ y, paths, circles })
  }
  return { width: laneCount * geo.slotPx, height: lines.length * rowPx, laneCount, rows }
}

/** Whether a glyph char is a node class (solid dot, merge/fork ring, WIP hollow node). */
function isNodeChar(char) {
  return char === '●' || char === '◎' || char === '○'
}

/**
 * Whether a crossed lane keeps a vertical below the current row: the next row opens with that
 * lane's up arm. buildGlyphLines marks every lane it still expects below a row that way (a
 * pass-through slot, a down-bearing node, or a seeded page-top slot), so the crossing drops to
 * the row bottom exactly when the lane actually continues there.
 * @param {{slots: Array<{mask?: number} | null>} | undefined} nextLine next glyph line (undefined on the last row)
 * @param {number} lane lane index
 * @returns {boolean}
 */
function continuesBelow(nextLine, lane) {
  if (nextLine === undefined) {
    return false
  }
  const slot = nextLine.slots[lane]
  return slot !== null && slot !== undefined && ((slot.mask ?? 0) & ARM_UP) !== 0
}

/**
 * Lane color of a colorIndex, wrapping modulo the palette length.
 * @param {{lane: string[]}} palette resolved palette
 * @param {number} colorIndex lane color index
 * @returns {string}
 */
function laneColor(palette, colorIndex) {
  const size = palette.lane.length
  return palette.lane[((colorIndex % size) + size) % size]
}

/**
 * Opacity of one lane: dimOpacity for every lane but the emphasized one, 1 otherwise. An emphasis
 * on a lane the scene does not contain dims nothing (the refs highlight may name a row that the
 * current page window dropped).
 * @param {number} lane lane index
 * @param {number | undefined} dimExceptLane emphasized lane (undefined = no emphasis)
 * @param {number} laneCount lane count of the scene
 * @returns {number}
 */
function dimOpacityOf(lane, dimExceptLane, laneCount) {
  if (dimExceptLane === undefined || dimExceptLane < 0 || dimExceptLane >= laneCount) {
    return 1
  }
  return lane === dimExceptLane ? 1 : SCENE_GEOMETRY.dimOpacity
}
