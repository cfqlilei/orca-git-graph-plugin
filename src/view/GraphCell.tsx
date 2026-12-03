// CMP-010 GraphCell: one row's lane glyph as inline SVG. The scene (paths + circles) comes from the
// pure builder (graph/scene.mjs), so this component only paints what the tests already assert.
// DP-20261201-05 adds the refs connector bridge: a horizontal segment from the refs cell's right
// edge (drawn left of the column edge, hence the negative x) to the node circle's outer edge.
import { rowViewBox } from '../graph/scene.mjs'
import type { SceneRow } from '../graph/scene.mjs'

/** Bridge end in scene coordinates: x = 0 is the graph column's left edge, the refs cell's right
 *  edge sits 6px left of it (the table grid gap). */
const REFS_BRIDGE_END_X = -6

/** GraphCell props: one scene row plus its geometry. */
export interface GraphCellProps {
  /** Scene row (paths + circles) of this line. */
  row: SceneRow
  /** Content width (lane count × slot width + padding), independent of the rendered column width. */
  width: number
  /** Horizontal translation (px): the centered position while it fits, the scroll offset once it overflows. */
  offset: number
  /** Rendered column width (px): the visible window the bridge must stay inside. */
  columnWidth: number
  /** Whether the row's refs primary badge draws the connector bridge to its node circle. */
  hasRefsLink: boolean
}

/**
 * Single-row SVG scene: solid 1px paths and r=3.5 node circles, colors from the built-in palette
 * (the dim opacity is already baked into each element by the scene builder).
 *
 * The viewBox starts at this row's own y: scene coordinates are in whole-scene space, so a fixed
 * origin would clip every row below the first (rowViewBox explains the failure it prevents).
 *
 * The SVG is always as wide as the content; the caller centers or slides it through `offset` and
 * clips it with the column's own overflow window.
 */
export function GraphCell(props: GraphCellProps) {
  // The row's single node carries the lane color and the geometry the bridge ends on (the bridge
  // opacity is the row dim in CSS, never the lane dim on top of it).
  const node = props.row.circles[0]
  // Bridge geometry: the gap end is pinned in viewport space (the scene coordinates are shifted by
  // `offset`), and the near end stops at the visible column edge. Four cases, no special casing:
  // - node inside the column: the bridge runs from the node's outer edge to the refs cell;
  // - node panned past the RIGHT edge: the bridge still runs, spanning the whole visible column and
  //   ending on the column's right boundary (the clamp below), never into the message column;
  // - node crossing the right boundary: same as past-the-edge, the visible part is a full span;
  // - node panned past the LEFT edge: no bridge at all — the line would point at nothing.
  const nodeRight = props.offset + node.cx + node.r
  const bridgeVisible = props.hasRefsLink && nodeRight >= REFS_BRIDGE_END_X
  return (
    <svg
      width={props.width}
      height={24}
      viewBox={rowViewBox(props.row, props.width)}
      style={{ transform: `translateX(${props.offset}px)` }}
      aria-hidden="true"
    >
      {/* Bridge under the lane paths: it spans the grid gap, ending at the circle's outer edge.
          It is the refs connector's continuation, so its fade comes from the row dim in CSS — not
          the lane opacity here, which would darken the middle of one line (DP-20261201-05 D-005). */}
      {bridgeVisible ? (
        <line
          className="refs-bridge"
          x1={Math.min(node.cx - node.r, props.columnWidth - props.offset)}
          y1={node.cy}
          x2={REFS_BRIDGE_END_X - props.offset}
          y2={node.cy}
        />
      ) : null}
      {props.row.paths.map((path, index) => (
        <path
          key={`p-${index}`}
          d={path.d}
          fill="none"
          stroke={path.color}
          strokeWidth={path.strokeWidth}
          strokeLinecap="round"
          opacity={path.opacity}
        />
      ))}
      {props.row.circles.map((circle, index) => (
        <circle
          key={`c-${index}`}
          className={circle.className ?? undefined}
          cx={circle.cx}
          cy={circle.cy}
          r={circle.r}
          fill={circle.fill ?? 'none'}
          stroke={circle.stroke ?? 'none'}
          strokeWidth={circle.stroke === null ? 0 : 1.5}
          opacity={circle.opacity}
        />
      ))}
    </svg>
  )
}
