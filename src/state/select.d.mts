// TS-side declarations for state/select.mjs (panel selectors, REQ-005 / REQ-007 / REQ-009).
import type { BadgeFlags, BranchMeta, RefEntry } from '../logic/refs-cell.mjs'

export declare function colWidthOf(colWidths: Record<string, number>, colId: string, widthScale: number): number

export declare function graphContentWidth(laneCount: number, slotPx: number): number

export declare function graphWidthOf(laneCount: number, slotPx: number, overridePx: number | null | undefined): number

/** Branch facts the refs badges read: the name set classifies refs, the meta map drives icons. */
export interface BranchLookup {
  names: Set<string>
  meta: Map<string, BranchMeta>
}

export declare function branchLookupOf(branchList: Array<{
  name: string
  isHead: boolean
  pushed: boolean
  worktree: string | null
}>): BranchLookup

export declare function refsCellOf(
  row: { kind: 'commit' | 'wip'; refs: string[] },
  lookup: BranchLookup
): {
  primary: RefEntry | null
  extra: number
  flags: BadgeFlags
}

export declare function refsIconPxOf(flags: BadgeFlags): number

export declare function refsLinkOf(
  row: { kind: 'commit' | 'wip'; isHead: boolean; refs: string[] },
  localBranches: ReadonlySet<string>
): {
  tone: RefEntry['tone']
  current: boolean
} | null

export declare function autofitRowsOf(
  rows: Array<{
    kind: 'commit' | 'wip'
    sha: string
    refs: string[]
    message: string
    author: string
    datetime: string
    files: number | null
    insertions: number | null
    deletions: number | null
  }>,
  lookup: BranchLookup
): Array<Record<string, string>>

export declare function searchParamOf(
  compiled: { ok: boolean; text?: string; field?: string },
  caseSensitive: boolean
): { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } | undefined

export declare function filterRowsBySearch<T extends { sha: string; message: string; author: string }>(
  rows: T[],
  compiled: { ok: boolean; text?: string; field?: string; test?: (value: string) => boolean }
): T[]

export declare function layoutInputOf(
  commits: Array<{ sha: string; parents: string[]; refs: string[] }>,
  ctx: { wipVisible: boolean; headSha: string | null }
): Array<{ sha: string; parents: string[]; refs: string[] }>

export declare function branchFocusOf(
  branchFilter: string,
  branchList: Array<{ name: string; sha?: string | null }>
): { name: string; sha: string } | null

export declare function wipVisibleOf(
  wip: { files: unknown[] } | null,
  headSha: string | null,
  branchFilter: string
): boolean

export declare function messageTextOf(message: string, opts: { fitWidth: number | null }): string
