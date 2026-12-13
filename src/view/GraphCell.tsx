// CMP-010 GraphCell: one row's lane glyph as inline SVG. The scene (paths + circles) comes from the
// pure builder (graph/scene.mjs), so this component only paints what the tests already assert.
// DP-20261201-05 adds the refs connector bridge: a horizontal segment from the refs cell's right
// edge (drawn left of the column edge, hence the negative x) to the node circle's outer edge.
import { rowViewBox, SCENE_GEOMETRY } from '../graph/scene.mjs'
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
  /** Whether the row's refs primary badge draws the connector bridge to its node circle. */
  hasRefsLink: boolean
}

/**
 * The viewBox starts at this row's own y: scene coordinates are in whole-scene space, so a fixed
 * origin would clip every row below the first (rowViewBox explains the failure it prevents).
 */
export function GraphCell(props: GraphCellProps) {
  const node = props.row.circles[0]
  return (
    <svg
      width={props.width}
      height={SCENE_GEOMETRY.rowPx}
      viewBox={rowViewBox(props.row, props.width)}
      aria-hidden="true"
    >
      {props.hasRefsLink ? (
        <line
          className="refs-bridge"
          x1={node.cx - node.r}
          y1={node.cy}
          x2={REFS_BRIDGE_END_X}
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
        />
      ))}
      {props.row.circles.map((circle, index) => (
        <circle
          key={`c-${index}`}
          cx={circle.cx}
          cy={circle.cy}
          r={circle.r}
          fill={circle.fill ?? 'none'}
          stroke={circle.stroke ?? 'none'}
          strokeWidth={circle.stroke === null ? 0 : SCENE_GEOMETRY.ringStrokeWidth}
        />
      ))}
    </svg>
  )
}
