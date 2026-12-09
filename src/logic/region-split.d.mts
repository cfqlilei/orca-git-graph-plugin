// TS-side declarations for logic/region-split.mjs (used by tsc -p .; the runtime loads the .mjs
// directly).

/** Default lower-region share (the old 3:1 split). */
export declare const DEFAULT_LOWER_SHARE: number
/** Minimum height either region keeps while dragging (px). */
export declare const MIN_REGION_PX: number
/** Lowest share the state accepts. */
export declare const MIN_SHARE: number
/** Highest share the state accepts. */
export declare const MAX_SHARE: number
/** Arrow-key step expressed in pixels of region height (px). */
export declare const KEY_STEP_PX: number

/** Pointer-drag geometry of the splitter. */
export interface DragGeometry {
  startLowerPx: number
  startUpperPx: number
  deltaY: number
  minPx?: number
}

/** Arrow-key step geometry of the splitter. */
export interface StepGeometry {
  share: number
  direction: number
  totalPx: number
  stepPx?: number
}

export declare function clampShare(share: number): number
export declare function shareFromDrag(geometry: DragGeometry): number
export declare function shareAfterStep(geometry: StepGeometry): number
