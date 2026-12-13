// Built-in lane palette (REQ-004, plan §6.2.3): frames only receive the --orca-* variables
// (F-005), so --git-graph-lane-* never reach a plugin and the panel ships its own five colors.

/** Lane colors per color scheme, index-compatible across schemes. */
export const LANE_PALETTE = {
  light: ['#ffb000', '#dc267f', '#994f00', '#40b0a6', '#b66dff'],
  dark: ['#ffb000', '#dc267f', '#ce9178', '#40b0a6', '#b66dff']
}

export const REF_COLOR_INDEX = -1
export const UPSTREAM_COLOR_INDEX = -2
export const LANE_PALETTE_SIZE = LANE_PALETTE.light.length

/**
 * Resolve the palette for a color scheme. Unknown schemes fall back to dark (the host's default
 * presentation) instead of yielding an empty palette.
 * @param {string | undefined} scheme 'light' | 'dark'
 * @returns {{lane: string[], ref: string}}
 */
export function paletteFor(scheme) {
  const key = scheme === 'light' ? 'light' : 'dark'
  return { lane: LANE_PALETTE[key], ref: key === 'light' ? '#007acc' : '#3794ff' }
}

/**
 * Lane color for a colorIndex (wraps modulo the palette length).
 * @param {{lane: string[], ref: string}} palette resolved palette
 * @param {number} colorIndex lane color index
 * @returns {string}
 */
export function laneColorOf(palette, colorIndex) {
  if (colorIndex === UPSTREAM_COLOR_INDEX) return '#b66dff'
  return colorIndex === REF_COLOR_INDEX ? palette.ref : palette.lane[colorIndex % palette.lane.length]
}
