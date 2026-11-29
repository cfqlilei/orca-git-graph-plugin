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

export declare function primaryRefOf(refs: string[]): RefEntry | null
export declare function extraRefCount(refs: string[]): number
export declare function fullRefsOf(refs: string[]): string[]
/** Width-budget truncation in width units (CJK = 2), shared with the autofit scale. */
export declare function clipTextByUnits(text: string, maxUnits: number): string
export declare function ellipsizeRef(name: string, max?: number): string
export declare const LABEL_MAX_CHARS: number
export declare function ellipsizeLabel(text: string, max?: number): string
export declare function aheadBehindText(ahead: number | null, behind: number | null): string
