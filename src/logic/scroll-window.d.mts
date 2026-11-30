// TS-side declarations for logic/scroll-window.mjs (scroll trigger predicates).

/** Distance from an edge that triggers a load, in viewport heights. */
export declare const NEAR_EDGE_SCREENS: 1

export declare function nearBottom(metrics: { scrollTop: number; clientHeight: number; scrollHeight: number }): boolean

export declare function nearTop(metrics: { scrollTop: number; clientHeight: number }): boolean

export declare function shouldFill(metrics: {
  scrollHeight: number
  clientHeight: number
  hasMoreOlder: boolean
  loadingKind: 'older' | 'newer' | 'statistics' | null
  atCap: boolean
}): boolean

export declare function pagingLabel(inputs: {
  loadingKind: 'older' | 'newer' | 'statistics' | null
  hasMoreOlder: boolean
  loadingLabel: string
  allLoadedLabel: string
}): string | null
