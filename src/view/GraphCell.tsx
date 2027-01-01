import { rowViewBox, SCENE_GEOMETRY } from '../graph/scene.mjs'
import type { SceneRow } from '../graph/scene.mjs'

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
    <>
      {props.hasRefsLink ? (
        <span
          className="refs-bridge"
          aria-hidden="true"
          style={{ width: `calc(var(--column-gap) + ${node.cx - node.r}px)` }}
        />
      ) : null}
      <svg
        width={props.width}
        height={SCENE_GEOMETRY.rowPx}
        viewBox={rowViewBox(props.row, props.width)}
        aria-hidden="true"
      >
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
    </>
  )
}
