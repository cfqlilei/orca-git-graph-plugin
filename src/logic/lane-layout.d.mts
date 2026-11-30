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

/** Child edge that leaves a page (kept for the next page's seed). */
export interface LaneSeedUpEdge {
  fromSha: string
  fromLane: number
  toSha: string
}

/** Cross-page layout seed (see lane-layout.mjs: active slots, leaving child edges, width floor). */
export interface LaneSeed {
  active: Array<string | null>
  upEdges: LaneSeedUpEdge[]
  laneCount: number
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
  /** Slot expectations left over at the page end (feeds layoutSeed). */
  endActive: Array<string | null>
}

/** Arm direction bitmasks (see lane-layout.mjs for the bit layout). */
export declare const ARM_UP: number
export declare const ARM_DOWN: number
export declare const ARM_LEFT: number
export declare const ARM_RIGHT: number

/** Lane glyph geometry, single source (REQ-014 / D-002: the tier only changes the slot width). */
export interface LaneTier {
  slotPx: number
}

export interface LaneTierGeometry extends LaneTier {
  halfSlotPx: number
}

export declare const LANE_TIERS: LaneTier[]
export declare const LANE_ROW_PX: number
export declare function laneTierGeometry(tier: number): LaneTierGeometry

/** Single-slot glyph (null = empty slot). */
export interface GlyphSlot {
  char: string
  colorIndex: number
  /**
   * Arm bitmask driving the solid Box-segment renderer. UP/DOWN are vertical arms, LEFT/RIGHT are
   * the cross-lane side arms: line slots carry the arms of their lane, node slots carry up/down
   * bits plus a side arm when the commit shifts lanes on its own row (0 when both vertical arms
   * are missing — the renderer keeps the geometry with transparent placeholder segments).
   */
  mask?: number
}

/** Render row (commit/wip carry a sha; one row per commit, no drawing-only rows). */
export interface GlyphLine {
  kind: 'commit' | 'wip'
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
  opts?: { paletteSize?: number, seed?: LaneSeed }
): LaneLayout

/** Export the seed a finished page layout hands to the next page. */
export declare function layoutSeed(layout: LaneLayout): LaneSeed

export declare function buildGlyphLines(
  commits: LaneCommit[],
  layout: LaneLayout,
  opts?: { wipSha?: string }
): GlyphResult

/** Lane index of a sha (null when absent → no highlight, no dim). */
export declare function laneOfSha(layout: LaneLayout, sha: string): number | null
