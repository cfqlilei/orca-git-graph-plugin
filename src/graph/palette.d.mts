// TS-side declarations for graph/palette.mjs (built-in lane palette, REQ-004).

export declare const REF_COLOR_INDEX: number
export declare const UPSTREAM_COLOR_INDEX: number
export declare const LANE_PALETTE_SIZE: number

export declare const LANE_PALETTE: { light: string[]; dark: string[] }

export interface ScenePalette {
  lane: string[]
  ref: string
}

export declare function paletteFor(scheme: string | undefined): ScenePalette

export declare function laneColorOf(palette: ScenePalette, colorIndex: number): string
