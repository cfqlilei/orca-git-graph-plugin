// TS-side declarations for logic/file-tree.mjs (changed-file grouping, REQ-009).

export interface FileEntryVM {
  path: string
  status: string
  add: number | null
  del: number | null
  noStat?: boolean
  /** WIP rows only: the change side the row belongs to (absent on commit rows). */
  area?: 'staged' | 'unstaged' | 'untracked'
  /** WIP rows only: the host reported a merge conflict for this path. */
  conflicted?: boolean
  /** WIP rows only: the file has a staged side (opening prefers the staged diff). */
  staged?: boolean
}

export interface FileTreeNode {
  name: string
  path: string
  kind: 'dir' | 'file'
  file?: FileEntryVM
  children: FileTreeNode[]
}

export interface VisibleRow {
  node: FileTreeNode
  depth: number
}

export declare function buildFileTree(files: FileEntryVM[]): FileTreeNode[]

export declare function countTreeRows(nodes: FileTreeNode[]): number

export declare function flattenVisible(nodes: FileTreeNode[], collapsed: Set<string>): VisibleRow[]

export declare function flattenFiles(nodes: FileTreeNode[]): FileEntryVM[]

export declare function statusTone(status: string): 'success' | 'warning' | 'danger' | 'accent' | 'neutral'

export declare function fileStatText(file: FileEntryVM, binaryLabel: string): string

export declare function lineTotals(files: FileEntryVM[]): { add: number; del: number } | null
