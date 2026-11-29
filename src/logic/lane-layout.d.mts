// TS-side declarations for lane-layout.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Layout input commit (topological order, new→old). */
export interface LaneCommit {
  sha: string
  parents: string[]
  refs?: string[]
}

/** Down edge (pointing at the parent row; dangling when missing across pages). */
export interface LaneDownEdge {
  toSha: string
  toLane: number
  dangling: boolean
}

/** Up edge (coming from a child row). */
export interface LaneUpEdge {
  fromSha: string
  fromLane: number
  dangling: boolean
}

/** Single-commit layout result. */
export interface LaneItem {
  sha: string
  laneIndex: number
  colorIndex: number
  upEdges: LaneUpEdge[]
  downEdges: LaneDownEdge[]
}

/** layoutLanes return. */
export interface LaneLayout {
  items: LaneItem[]
  laneCount: number
  paletteSize: number
}

/** Arm direction bitmasks (see lane-layout.mjs for the bit layout). */
export declare const ARM_UP: number
export declare const ARM_DOWN: number
export declare const ARM_LEFT: number
export declare const ARM_RIGHT: number

/** Lane glyph geometry (table redesign REQ-006 / D-02): thin 2px lines over the 24px row. */
export declare const LANE_SLOT_PX: number
export declare const LANE_ROW_PX: number
export declare const VERT_W_PX: number
export declare const HORZ_H_PX: number
export declare const ELBOW_TOP_PX: number
export declare const ELBOW_BOTTOM_PX: number
/** Node-row geometry (acceptance fixes REQ-003): upper arm 2×8 + dot 8×8 + lower arm 2×8 = 24. */
export declare const NODE_DOT_PX: number
export declare const NODE_ARM_PX: number

/** Single-slot glyph (null = empty slot). */
export interface GlyphSlot {
  char: string
  colorIndex: number
  /**
   * Arm bitmask driving the solid Box-segment renderer. Line slots carry their full arm
   * combination; node slots carry up/down bits only (0 when both arms are missing — the renderer
   * keeps the geometry with transparent placeholder segments).
   */
  mask?: number
}

/** Render row (commit/wip carry a sha; elbow is the elbow line). */
export interface GlyphLine {
  kind: 'commit' | 'wip' | 'elbow'
  sha?: string
  slots: Array<GlyphSlot | null>
}

/** buildGlyphLines return. */
export interface GlyphResult {
  lines: GlyphLine[]
  laneCount: number
}

export declare function layoutLanes(
  commits: LaneCommit[],
  opts?: { paletteSize?: number }
): LaneLayout

export declare function buildGlyphLines(
  commits: LaneCommit[],
  layout: LaneLayout,
  opts?: { wipSha?: string }
): GlyphResult

/** Lane index of a sha (null when absent → no highlight, no dim). */
export declare function laneOfSha(layout: LaneLayout, sha: string): number | null
