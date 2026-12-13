// TS-side declarations for graph/scene.mjs (SVG scene builder, REQ-002 / REQ-003).

import type { GlyphLine } from '../logic/lane-layout.mjs'
import type { ScenePalette } from './palette.mjs'

/** Fixed scene geometry (single source for the renderer and tests). */
export interface SceneGeometry {
  rowPx: number
  strokeWidth: number
  nodeRadius: number
  ringStrokeWidth: number
}

export declare const SCENE_GEOMETRY: SceneGeometry

/** One SVG path of a scene row. */
export interface ScenePath {
  d: string
  color: string
  strokeWidth: number
}

/** One SVG circle of a scene row (fill null = hollow ring). */
export interface SceneCircle {
  cx: number
  cy: number
  r: number
  fill: string | null
  stroke: string | null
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

/** One row's SVG viewBox: the row's own rowPx band of the scene's y space. */
export declare function rowViewBox(row: Pick<SceneRow, 'y'>, width: number): string

export declare function sceneOf(lines: GlyphLine[], palette: ScenePalette): Scene
