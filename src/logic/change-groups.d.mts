// TS-side declarations for logic/change-groups.mjs (WIP change grouping, REQ-001 / REQ-003).
import type { FileTreeNode } from './file-tree.mjs'

/** The side one change row belongs to. */
export type ChangeArea = 'staged' | 'unstaged' | 'untracked'

/** One wip.status file row (the projection the worker sends). */
export interface WipFileRow {
  path: string
  staged?: string | null
  unstaged?: string | null
  untracked?: boolean
  conflicted?: boolean
  stats?: Partial<Record<ChangeArea, { add: number; del: number }>>
}

/** One side-expanded change row (the view model both groups render). */
export interface ChangeRowVM {
  path: string
  status: string
  add: number | null
  del: number | null
  noStat?: boolean
  area: ChangeArea
  conflicted: boolean
}

/** The two change groups of the WIP row. */
export interface ChangeGroups {
  staged: ChangeRowVM[]
  changes: ChangeRowVM[]
}

export declare function rowKindOf(file: WipFileRow, area: ChangeArea): ChangeRowVM

export declare function groupsOf(files: WipFileRow[]): ChangeGroups

export declare function pathsUnder(node: FileTreeNode): string[]

export declare function groupPaths(rows: Array<{ path: string }>): string[]
