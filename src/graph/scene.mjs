// SVG scene builder (REQ-002 / REQ-003, plan §6.2.3): pure conversion from the lane glyph lines
// (buildGlyphLines output) into per-row SVG paths and circles at the host's own commit-graph
// geometry (F-007): swimlane 11px, row 24px, 1px solid round-cap stroke, node r=3.5.
// Rules:
// - a cross-lane link draws one path: source dot edge -> row middle line -> quarter arc -> target
//   lane -> row bottom, with the target lane's color and opacity (one edge, one color)
// - a node slot draws its arm segments up to the circle border (one per side present in its arm
//   mask) and its circle; plain commits are solid, merge/fork rings stroke their lane color, and
//   the WIP ring carries the 'wip-node' class whose paint comes from panel CSS (--orca-primary)
// - a line slot carries vertical arms only: either side draws the full row segment, so adjacent
//   rows tile without a seam (no cross-lane arm or next-row stub remains)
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

/** Node glyph classes: hollow ring vs solid dot. */
const RING_CHARS = new Set(['◎', '○'])

/**
 * Build the SVG scene for a glyph line sequence.
 * @param {Array<{kind: string, sha?: string, slots: Array<{char: string, colorIndex: number, mask?: number} | null>, links?: Array<{fromLane: number, toLane: number, colorIndex: number}>}>} lines glyph lines
 * @param {{slotPx: number}} geo lane tier geometry (slot width only; the line width stays 1)
 * @param {{lane: string[]}} palette resolved theme palette
 * @param {{dimExceptLane?: number}} [opts] refs highlight: every other lane takes dimOpacity
 * @returns {{width: number, height: number, laneCount: number, rows: Array<{y: number,
 *   paths: Array<{d: string, color: string, strokeWidth: number, opacity: number}>,
 *   circles: Array<{cx: number, cy: number, r: number, fill: string | null, stroke: string | null, className: string | null, opacity: number}>}>}}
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
  const bendRadius = SCENE_GEOMETRY.bendRadius
  const rows = []
  for (let r = 0; r < lines.length; r++) {
    const line = lines[r]
    const y = r * rowPx
    const bendY = y + rowPx / 2
    const paths = []
    const circles = []
    // Cross-lane links first: one path per edge, single color and opacity from the target lane.
    // The layout sorts longer edges first, so a shared horizontal stretch shows the shortest
    // edge's color (a pixel can only carry one color).
    for (const link of line.links ?? []) {
      const fromX = link.fromLane * geo.slotPx + geo.slotPx / 2
      const toX = link.toLane * geo.slotPx + geo.slotPx / 2
      const step = toX > fromX ? 1 : -1
      const sweep = step > 0 ? 1 : 0
      paths.push({
        d: `M ${fromX + step * SCENE_GEOMETRY.nodeRadius} ${bendY} L ${toX - step * bendRadius} ${bendY} A ${bendRadius} ${bendRadius} 0 0 ${sweep} ${toX} ${bendY + bendRadius} L ${toX} ${y + rowPx}`,
        color: laneColor(palette, link.colorIndex),
        strokeWidth: SCENE_GEOMETRY.strokeWidth,
        opacity: dimOpacityOf(link.toLane, opts.dimExceptLane, laneCount)
      })
    }
    // Slots: a node keeps its vertical arms and circle; a line slot carries vertical arms only,
    // either of which draws the full row so adjacent rows tile without a seam.
    for (let lane = 0; lane < line.slots.length; lane++) {
      const slot = line.slots[lane]
      if (slot === null) {
        continue
      }
      const x = lane * geo.slotPx + geo.slotPx / 2
      const color = laneColor(palette, slot.colorIndex)
      const opacity = dimOpacityOf(lane, opts.dimExceptLane, laneCount)
      const mask = slot.mask ?? 0
      const up = (mask & ARM_UP) !== 0
      const down = (mask & ARM_DOWN) !== 0
      if (isNodeChar(slot.char)) {
        // The node's own vertical stops on the circle border: a hollow ring (merge/fork ◎, WIP ○)
        // is transparent inside, so an arm reaching the center shows through the ring.
        const radius = SCENE_GEOMETRY.nodeRadius
        if (up) {
          paths.push({
            d: `M ${x} ${y} L ${x} ${bendY - radius}`,
            color,
            strokeWidth: SCENE_GEOMETRY.strokeWidth,
            opacity
          })
        }
        if (down) {
          paths.push({
            d: `M ${x} ${bendY + radius} L ${x} ${y + rowPx}`,
            color,
            strokeWidth: SCENE_GEOMETRY.strokeWidth,
            opacity
          })
        }
        const isWipNode = slot.char === '○'
        const ring = RING_CHARS.has(slot.char)
        circles.push({
          cx: x,
          cy: bendY,
          r: SCENE_GEOMETRY.nodeRadius,
          fill: ring ? null : color,
          stroke: ring && !isWipNode ? color : null,
          className: isWipNode ? 'wip-node' : null,
          opacity
        })
        continue
      }
      if (up || down) {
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
