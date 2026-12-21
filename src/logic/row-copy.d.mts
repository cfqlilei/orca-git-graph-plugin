// TS-side declarations for logic/row-copy.mjs (row-menu copy item text resolution).
import type { TableRowVM } from '../state/rows.mjs'

/** Panel facts the copy items read. */
export interface RowCopyContext {
  localBranches: ReadonlySet<string>
  remoteUrl: string | null
  workspacePath: string | null
  /** Expanded ref right-clicked: the copy-branch rule reads it instead of the row refs. */
  targetRef?: string | null
}

export declare function rowCopyTextOf(id: string, row: TableRowVM, ctx: RowCopyContext): string | null
