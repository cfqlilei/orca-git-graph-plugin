// TS-side declarations for logic/region-head.mjs (commit-history header metadata).

/** Facts the commit-history header metadata reads. */
export interface RegionHeadFacts {
  selectedSha?: string | null
  repoBranch?: string | null
}

/** Header metadata: selected-commit short SHA text/tooltip and current-branch display/copy facts. */
export interface RegionHeadMeta {
  shaText: string | null
  shaTitle: string | null
  branchText: string
  branchCopyable: boolean
  branchValue: string | null
}

export declare function regionHeadMetaOf(facts?: RegionHeadFacts): RegionHeadMeta
