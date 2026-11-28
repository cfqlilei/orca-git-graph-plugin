// lane-layout.mjs 的 TS 侧声明（tsc -p . 用；运行时直接加载 .mjs）。

/** 布局输入提交（拓扑序新→旧）。 */
export interface LaneCommit {
  sha: string
  parents: string[]
  refs?: string[]
}

/** 下行连边（指向父行；跨页缺失时 dangling）。 */
export interface LaneDownEdge {
  toSha: string
  toLane: number
  dangling: boolean
}

/** 上行连边（来自子行）。 */
export interface LaneUpEdge {
  fromSha: string
  fromLane: number
  dangling: boolean
}

/** 单提交布局结果。 */
export interface LaneItem {
  sha: string
  laneIndex: number
  colorIndex: number
  upEdges: LaneUpEdge[]
  downEdges: LaneDownEdge[]
}

/** layoutLanes 返回。 */
export interface LaneLayout {
  items: LaneItem[]
  laneCount: number
  paletteSize: number
}

/** 单槽字形（null 为空槽）。 */
export interface GlyphSlot {
  char: string
  colorIndex: number
}

/** 渲染行（commit/wip 带 sha；elbow 为肘形线）。 */
export interface GlyphLine {
  kind: 'commit' | 'wip' | 'elbow'
  sha?: string
  slots: Array<GlyphSlot | null>
}

/** buildGlyphLines 返回。 */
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
