// TS-side declarations for logic/file-menu.mjs (changed-file context menu model).

/** One file-row menu entry: the id the view maps to a label. */
export interface FileMenuItem {
  id: string
}

/** Panel facts the file menu filters on. */
export interface FileMenuContext {
  stageSupported: boolean
  /** Whether the row is conflicted (its staging actions are hidden). */
  conflicted: boolean
}

export declare function fileMenuOf(
  row: { path: string; area?: string; conflicted?: boolean },
  ctx: FileMenuContext
): FileMenuItem[][]
