// Built-in lane palette (REQ-004, plan §6.2.3): frames only receive the --orca-* variables
// (F-005), so --git-graph-lane-* never reach a plugin and the panel ships its own five colors.

/** Lane colors per color scheme, index-compatible across schemes. */
export const LANE_PALETTE = {
  light: ['#246bd6', '#8853cd', '#188455', '#c16a16', '#c43d78'],
  dark: ['#77adff', '#bc97ff', '#5dcf9a', '#f5aa60', '#f486b7']
}

export const LANE_PALETTE_SIZE = LANE_PALETTE.light.length

/**
 * Resolve the palette for a color scheme. Unknown schemes fall back to dark (the host's default
 * presentation) instead of yielding an empty palette.
 * @param {string | undefined} scheme 'light' | 'dark'
 * @returns {{lane: string[]}}
 */
export function paletteFor(scheme) {
  const key = scheme === 'light' ? 'light' : 'dark'
  return { lane: LANE_PALETTE[key] }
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
