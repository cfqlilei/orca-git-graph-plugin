// P0 feasibility probe: draws two lanes with the host's own commit-graph geometry
// (11px swimlane, 24px row, 1px solid stroke, r=3.5 node) so the capture shows whether the html
// carrier paints solid vector lines at all. Replaced by the real scene renderer in P4.
import './panel.css'

/** Lane colors mirroring the host palette for the probe only (the real palette lands in P1). */
const PROBE_COLORS = ['#ffb000', '#dc267f']

export function LaneProbe(props: { hostReachable: boolean; api: { major: number; minor: number } | null }) {
  const laneWidth = 11
  const rowHeight = 24
  const rows = 4
  const width = laneWidth * 2
  const height = rowHeight * rows
  return (
    <div className="panel">
      <div className="meta">
        <span>{props.hostReachable ? 'host ok' : 'host missing'}</span>
        <span>{props.api === null ? 'api n/a' : `api ${props.api.major}.${props.api.minor}`}</span>
      </div>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {PROBE_COLORS.map((color, lane) => {
          const x = lane * laneWidth + laneWidth / 2
          return (
            <g key={lane}>
              <path
                d={`M ${x} 0 L ${x} ${height}`}
                stroke={color}
                strokeWidth={1}
                strokeLinecap="round"
                fill="none"
              />
              <circle cx={x} cy={rowHeight / 2} r={3.5} fill={color} />
            </g>
          )
        })}
        <path
          d={`M ${laneWidth / 2} ${rowHeight * 1.5} L ${laneWidth / 2} ${rowHeight * 3} L ${laneWidth * 1.5} ${rowHeight * 3} L ${laneWidth * 1.5} ${rowHeight * 3.5}`}
          stroke={PROBE_COLORS[1]}
          strokeWidth={1}
          fill="none"
        />
      </svg>
    </div>
  )
}
