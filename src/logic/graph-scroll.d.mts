// TS-side declarations for graph-scroll.mjs (graph column horizontal scroll geometry).
export declare const GRAPH_THUMB_MIN_PX: number

export declare const GRAPH_FOLLOW_MS: number

export declare const GRAPH_ANCHOR_RATIO: number

export declare function graphAnchorLine(containerTop: number, clientHeight: number): number

export declare function graphScrollMax(contentWidth: number, columnWidth: number): number

export declare function graphOffsetOf(contentWidth: number, columnWidth: number, scrollLeft: number): number

export declare function graphThumbWidth(trackWidth: number, contentWidth: number, columnWidth: number): number

export declare function graphThumbLeft(trackWidth: number, thumbWidth: number, scrollLeft: number, max: number): number

export declare function graphScrollFromThumbDrag(
  startScroll: number,
  deltaX: number,
  trackWidth: number,
  thumbWidth: number,
  max: number
): number

export declare function graphScrollFromWheel(scrollLeft: number, delta: number, max: number): number

export declare function graphNodeVisible(nodeX: number, scrollLeft: number, columnWidth: number, radius: number): boolean

export declare function graphFollowTarget(nodeX: number, columnWidth: number, max: number): number

export declare function graphEaseOut(progress: number): number
