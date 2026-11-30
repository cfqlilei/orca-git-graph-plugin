// TS-side declarations for state/rows.mjs (row view model builder, REQ-009).

/** One commit/WIP page row before view-model resolution. */
export interface RowInput {
  sha: string
  parents: string[]
  refs: string[]
  message: string
  author: string
  date: string
  /** Per-commit line statistics; null when the host page carries none. */
  statistics: { files: number; insertions: number; deletions: number } | null
}

/** Table row view model: one shape for commit rows and the WIP virtual row. */
export interface TableRowVM {
  kind: 'commit' | 'wip'
  sha: string
  datetime: string
  refs: string[]
  message: string
  author: string
  files: number | null
  insertions: number | null
  deletions: number | null
  isHead: boolean
  ahead: number | null
  behind: number | null
  worktree: string | null
}

export declare function toRowVM(commit: RowInput, ctx: Record<string, any>): TableRowVM

export declare function rowsOf(commits: RowInput[], ctx: Record<string, any>): TableRowVM[]
