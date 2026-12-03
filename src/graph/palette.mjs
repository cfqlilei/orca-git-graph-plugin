// Built-in lane palette (REQ-004, plan §6.2.3): frames only receive the --orca-* variables
// (F-005), so --git-graph-lane-* never reach a plugin and the panel ships its own five colors.
// Dark values are the host's own --git-graph-lane-1..5 hex (F-007), light values are the same
// hues darkened for a light background. One colorIndex picks the same lane in both schemes.

/** Lane color count (colorIndex modulo base). */
export const LANE_PALETTE_SIZE = 5

/** Lane colors per color scheme, index-compatible across schemes. */
export const LANE_PALETTE = {
  light: ['#bf8803', '#c0195e', '#7a3f00', '#2a8f86', '#8b4fd6'],
  dark: ['#ffb000', '#dc267f', '#994f00', '#40b0a6', '#b66dff']
}

/** WIP ring color per scheme: the working-changes hollow ring stays solid and sits outside the lane list. */
export const WIP_NODE_COLOR = {
  light: '#e40014',
  dark: '#ff6568'
}

/**
 * Resolve the palette for a color scheme. Unknown schemes fall back to dark (the host's default
 * presentation) instead of yielding an empty palette.
 * @param {string | undefined} scheme 'light' | 'dark'
 * @returns {{lane: string[], wip: string}}
 */
export function paletteFor(scheme) {
  const key = scheme === 'light' ? 'light' : 'dark'
  return { lane: LANE_PALETTE[key], wip: WIP_NODE_COLOR[key] }
}

/**
 * Lane color for a colorIndex (wraps modulo the palette length).
 * @param {{lane: string[]}} palette resolved palette
 * @param {number} colorIndex lane color index
 * @returns {string}
 */
export function laneColorOf(palette, colorIndex) {
  const index = ((colorIndex % palette.lane.length) + palette.lane.length) % palette.lane.length
  return palette.lane[index]
}
