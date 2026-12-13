import { ARM_UP, ARM_DOWN, LANE_ROW_PX } from '../logic/lane-layout.mjs'
import { laneColorOf } from './palette.mjs'

const strokeWidth = 1

/** Fixed geometry, single source for the renderer and the tests. */
export const SCENE_GEOMETRY = {
  /** Row height (px); mirrors the table's fixed row height. */
  rowPx: LANE_ROW_PX,
  /** Solid stroke width (px). */
  strokeWidth,
  centerShift: (strokeWidth % 2) / 2,
  /** Node radius (px). */
  nodeRadius: 3.5,
  ringStrokeWidth: 1.5,
  /** Opacity of a non-target lane under a refs highlight. */
  dimOpacity: 0.2
}

/** Node glyph classes: hollow ring vs solid dot. */
const RING_CHARS = new Set(['◎', '○'])

/**
 * One row's SVG viewBox: the row's own band of the scene's y space.
 *
 * Why per-row offset: the scene emits coordinates in whole-scene space (`row * rowPx`), while the
 * table paints each row in its own <svg>. A fixed `0 0 w h` viewBox clips every row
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
  const { rowPx, nodeRadius, centerShift } = SCENE_GEOMETRY
  const laneCenter = (lane) => lane * geo.slotPx + geo.slotPx / 2 + centerShift
  const rows = []
  for (let r = 0; r < lines.length; r++) {
    const line = lines[r]
    const y = r * rowPx
    const bendY = y + rowPx / 2 + centerShift
    const paths = []
    const circles = []
    // Cross-lane links first: one path per edge, single color and opacity from the target lane.
    for (const link of line.links ?? []) {
      const fromX = laneCenter(link.fromLane)
      const toX = laneCenter(link.toLane)
      const step = toX > fromX ? 1 : -1
      const startX = fromX + step * nodeRadius
      paths.push({
        d: `M ${startX} ${bendY} C ${(startX + toX) / 2} ${bendY} ${toX} ${bendY} ${toX} ${y + rowPx}`,
        color: laneColorOf(palette, link.colorIndex),
        strokeWidth,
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
      const x = laneCenter(lane)
      const color = laneColorOf(palette, slot.colorIndex)
      const opacity = dimOpacityOf(lane, opts.dimExceptLane, laneCount)
      const mask = slot.mask ?? 0
      const up = (mask & ARM_UP) !== 0
      const down = (mask & ARM_DOWN) !== 0
      if (isNodeChar(slot.char)) {
        // The node's own vertical stops on the circle border: a hollow ring (merge/fork ◎, WIP ○)
        // is transparent inside, so an arm reaching the center shows through the ring.
        if (up) {
          paths.push({
            d: `M ${x} ${y} L ${x} ${bendY - nodeRadius}`,
            color,
            strokeWidth,
            opacity
          })
        }
        if (down) {
          paths.push({
            d: `M ${x} ${bendY + nodeRadius} L ${x} ${y + rowPx}`,
            color,
            strokeWidth,
            opacity
          })
        }
        const ring = RING_CHARS.has(slot.char)
        circles.push({
          cx: x,
          cy: bendY,
          r: nodeRadius,
          fill: ring ? null : color,
          stroke: ring ? color : null,
          opacity
        })
        continue
      }
      if (up || down) {
        paths.push({ d: `M ${x} ${y} L ${x} ${y + rowPx}`, color, strokeWidth, opacity })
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
