import { LANE_ROW_PX, LANE_SLOT_PX } from '../logic/lane-layout.mjs'
import { laneColorOf } from './palette.mjs'

export const SCENE_GEOMETRY = {
  rowPx: LANE_ROW_PX,
  strokeWidth: 1,
  nodeRadius: 3.5,
  ringStrokeWidth: 1.5
}

const background = 'var(--panel-bg)'
const laneX = index => (index + 1) * LANE_SLOT_PX
const turn = `A ${LANE_SLOT_PX} ${LANE_SLOT_PX} 0 0 1`

export function rowViewBox(row, width) {
  return `0 ${row.y} ${width} ${SCENE_GEOMETRY.rowPx}`
}

function nodeCircles(line, cx, cy, color) {
  const { nodeRadius, ringStrokeWidth } = SCENE_GEOMETRY
  const circle = (r, fill, stroke = null) => ({ cx, cy, r, fill, stroke })
  if (line.kind === 'wip') return [circle(nodeRadius, null, color)]
  if (line.isHead) return [circle(nodeRadius + 3, color, background), circle(ringStrokeWidth, background)]
  if (line.parentCount > 1) return [circle(nodeRadius + 1, color), circle(nodeRadius - 1.5, background)]
  return [circle(nodeRadius, color)]
}

function sceneRow(line, y, palette) {
  const { input, output, laneIndex, parentCount } = line
  const cx = laneX(laneIndex)
  const cy = y + LANE_ROW_PX / 2
  const bottom = y + LANE_ROW_PX
  const paths = []
  const draw = (lane, d) => paths.push({
    d, color: laneColorOf(palette, lane.colorIndex), strokeWidth: SCENE_GEOMETRY.strokeWidth
  })

  let target = 0
  for (let i = 0; i < input.length; i++) {
    const lane = input[i]
    if (lane.reservedFor !== undefined) {
      if (laneIndex !== 0 || parentCount > 0) target++
      continue
    }
    const x = laneX(i)
    if (lane.sha === line.sha) {
      if (i !== laneIndex) {
        draw(lane, `M ${x} ${y} ${turn} ${x - LANE_SLOT_PX} ${cy} H ${cx}`)
      } else if (parentCount) {
        target++
      }
      continue
    }
    if (target === i) {
      draw(lane, `M ${x} ${y} V ${bottom}`)
    } else {
      const to = laneX(target)
      draw(lane, `M ${x} ${y} V ${y + 6} A 5 5 0 0 1 ${x - 5} ${cy} H ${to + 5} A 5 5 0 0 0 ${to} ${cy + 5} V ${bottom}`)
    }
    target++
  }

  for (let p = 1; p < parentCount; p++) {
    const index = output.length - p
    const x = laneX(index)
    draw(output[index], `M ${cx} ${cy} H ${x - LANE_SLOT_PX} ${turn} ${x} ${bottom}`)
  }

  if (input[laneIndex]?.sha === line.sha) draw(input[laneIndex], `M ${cx} ${y} V ${cy}`)
  if (parentCount) {
    const start = line.kind === 'wip' ? cy + SCENE_GEOMETRY.nodeRadius : cy
    draw(line, `M ${cx} ${start} V ${bottom}`)
  }
  return { y, paths, circles: nodeCircles(line, cx, cy, laneColorOf(palette, line.colorIndex)) }
}

export function sceneOf(lines, palette) {
  const laneCount = lines[0]?.laneCount ?? 0
  const rows = lines.map((line, i) => sceneRow(line, i * LANE_ROW_PX, palette))
  return { width: laneCount ? laneX(laneCount) : 0, height: lines.length * LANE_ROW_PX, laneCount, rows }
}
