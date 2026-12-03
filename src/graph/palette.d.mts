// TS-side declarations for graph/palette.mjs (built-in lane palette, REQ-004).

/** Four scheme names the panel knows. */
export declare const LANE_PALETTE_SIZE: number

export declare const LANE_PALETTE: { light: string[]; dark: string[] }

/** WIP ring color per scheme (outside the lane color list). */
export declare const WIP_NODE_COLOR: { light: string; dark: string }

/** Resolved palette of one color scheme (lane colors plus the WIP ring color). */
export interface ScenePalette {
  lane: string[]
  wip: string
}

export declare function paletteFor(scheme: string | undefined): ScenePalette

export declare function laneColorOf(palette: ScenePalette, colorIndex: number): string
