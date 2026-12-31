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
  fetchRepositorySupported: boolean
  localBranches: ReadonlySet<string>
  /** Expanded ref right-clicked: the copy-branch rule reads it instead of the row refs. */
  targetRef?: string | null
  /** Primary badge right-clicked: switchTargetOf reads the row's primary badge. */
  fromBadge?: boolean
  /** Checked-out branch of the selected repository (the switch target must differ from it). */
  currentBranch?: string | null
}

export declare function switchTargetOf(row: TableRowVM, ctx: RowMenuContext): string | null
export declare function rowMenuOf(row: TableRowVM, ctx: RowMenuContext): RowMenuItem[][] | null
