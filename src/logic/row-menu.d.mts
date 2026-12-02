// TS-side declarations for logic/row-menu.mjs (row context-menu model).
import type { TableRowVM } from '../state/rows.mjs'

/** One row-menu entry: the id the view maps to a label plus the busy disable flag. */
export interface RowMenuItem {
  id: string
  disabled?: boolean
}

/** Panel facts the row menu filters on. */
export interface RowMenuContext {
  rootRepo: boolean
  hasRemote: boolean
  hasWorkspacePath: boolean
  busy: boolean
  writeSupported: boolean
  localBranches: ReadonlySet<string>
}

export declare function rowMenuOf(row: TableRowVM, ctx: RowMenuContext): RowMenuItem[][] | null
