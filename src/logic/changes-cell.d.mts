// TS-side declarations for changes-cell.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Row fields the changes-cell formatter reads (commit rows and the WIP row). */
export interface ChangesRow {
  files?: number | null
  insertions?: number | null
  deletions?: number | null
}

export declare function changesTextOf(row: ChangesRow): string
