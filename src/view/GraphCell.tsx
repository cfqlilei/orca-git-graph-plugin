// CMP-010 GraphCell: one row's lane glyph as inline SVG. The scene (paths + circles) comes from the
// pure builder (graph/scene.mjs), so this component only paints what the tests already assert.
import { rowViewBox } from '../graph/scene.mjs'
import type { SceneRow } from '../graph/scene.mjs'

/** GraphCell props: one scene row plus its geometry. */
export interface GraphCellProps {
  /** Scene row (paths + circles) of this line. */
  row: SceneRow
  /** Content width (lane count × slot width + padding), independent of the rendered column width. */
  width: number
  /** Horizontal translation (px): the centered position while it fits, the scroll offset once it overflows. */
  offset: number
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
  return (
    <svg
      width={props.width}
      height={24}
      viewBox={rowViewBox(props.row, props.width)}
      style={{ transform: `translateX(${props.offset}px)` }}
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
          opacity={path.opacity}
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
          strokeWidth={circle.stroke === null ? 0 : 1.5}
          opacity={circle.opacity}
        />
      ))}
    </svg>
  )
}
