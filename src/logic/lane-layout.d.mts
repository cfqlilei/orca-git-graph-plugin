export const LANE_SLOT_PX: number
export const LANE_ROW_PX: number

export interface LaneCommit {
  sha: string
  parents: string[]
  refs?: string[]
}

interface Lane {
  sha: string
  colorIndex: number
}

type LaneSlot = Lane | { reservedFor: string }

export interface LaneSeed {
  active: LaneSlot[]
  nextColor: number
  laneCount: number
}

export interface LaneItem extends Lane {
  laneIndex: number
  input: LaneSlot[]
  output: LaneSlot[]
}

export interface LaneLayout {
  items: LaneItem[]
  laneCount: number
  seed: LaneSeed
}

export interface GlyphLine extends LaneItem {
  kind: 'commit' | 'wip'
  isHead: boolean
  parentCount: number
  laneCount: number
}

export declare function layoutLanes(
  commits: LaneCommit[],
  opts?: { paletteSize?: number, seed?: LaneSeed, headSha?: string | null, upstreamSha?: string | null, mainlineSha?: string | null }
): LaneLayout

export declare function layoutSeed(layout: LaneLayout): LaneSeed

export declare function buildGlyphLines(
  commits: LaneCommit[],
  layout: LaneLayout,
  opts?: { wipSha?: string, headSha?: string | null }
): { lines: GlyphLine[], laneCount: number }
