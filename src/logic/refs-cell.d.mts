// TS-side declarations for refs-cell.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Primary-ref kind: 'head' covers both the arrow form and a detached bare HEAD. */
export type RefKind = 'head' | 'branch' | 'tag' | 'remote'

/** Badge tone carried by a ref entry. */
export type RefTone = 'accent' | 'neutral' | 'success' | 'warning'

/** One classified ref entry. */
export interface RefEntry {
  kind: RefKind
  label: string
  tone: RefTone
}

/** One local branch's status facts behind the badge status icons. */
export interface BranchMeta {
  isHead: boolean
  pushed: boolean
  worktree: boolean
}

/** Status icon facts one branch badge carries (REQ-001..003). */
export interface BadgeFlags {
  head: boolean
  pushed: boolean
  worktree: boolean
}

export declare function primaryRefOf(refs: string[], localBranches: ReadonlySet<string>): RefEntry | null
/** Copyable branch label of a ref list: HEAD/local branch/remote primary label, null for tags/empty. */
export declare function copyBranchLabelOf(refs: string[], localBranches: ReadonlySet<string>): string | null
export declare function extraRefCount(refs: string[], localBranches: ReadonlySet<string>): number
export declare function fullRefsOf(refs: string[], localBranches: ReadonlySet<string>): string[]
export declare function badgeFlagsOf(entry: RefEntry | null, meta: BranchMeta | null): BadgeFlags
/** Inline connector variables of one row (the row's --refs-link family). */
export interface RefsLinkStyle {
  '--refs-link': string
  '--refs-link-w': string
}
export declare function refsLinkStyleOf(row: { kind: 'commit' | 'wip'; isHead?: boolean }, laneColor: string): RefsLinkStyle
/** Width-budget truncation in width units (CJK = 2), shared with the autofit scale. */
export declare function clipTextByUnits(text: string, maxUnits: number): string
export declare const LABEL_MAX_CHARS: number
export declare function ellipsizeLabel(text: string, max?: number): string
