// TS-side declarations for graph/scene.mjs (SVG scene builder, REQ-002 / REQ-003).

/** Fixed scene geometry (single source for the renderer and tests). */
export interface SceneGeometry {
  rowPx: number
  strokeWidth: number
  nodeRadius: number
  /** Quarter-arc radius of a cross-lane bend (px). */
  bendRadius: number
  dimOpacity: number
}

export declare const SCENE_GEOMETRY: SceneGeometry

/** One SVG path of a scene row. */
export interface ScenePath {
  d: string
  color: string
  strokeWidth: number
  opacity: number
}

/** One SVG circle of a scene row (fill null = hollow ring). */
export interface SceneCircle {
  cx: number
  cy: number
  r: number
  fill: string | null
  stroke: string | null
  /** CSS class hook of the circle (`wip-node` on the WIP ring), null for every other node. */
  className: string | null
  opacity: number
}

/** One rendered row. */
export interface SceneRow {
  y: number
  paths: ScenePath[]
  circles: SceneCircle[]
}

/** Whole scene: size plus per-row draw data. */
export interface Scene {
  width: number
  height: number
  laneCount: number
  rows: SceneRow[]
}

/** Input line (a subset of GlyphLine: only what the scene needs). */
export interface SceneLine {
  kind: string
  sha?: string
  slots: Array<{ char: string; colorIndex: number; mask?: number } | null>
  /** Cross-lane edges leaving this row, longest first; one single-color path each. */
  links?: Array<{ fromLane: number; toLane: number; colorIndex: number }>
}

/** Scene palette (lane colors only). */
export interface ScenePalette {
  lane: string[]
}

/** One row's SVG viewBox: the row's own rowPx band of the scene's y space. */
export declare function rowViewBox(row: Pick<SceneRow, 'y'>, width: number): string

export declare function sceneOf(
  lines: SceneLine[],
  geo: { slotPx: number },
  palette: ScenePalette,
  opts?: { dimExceptLane?: number }
): Scene
