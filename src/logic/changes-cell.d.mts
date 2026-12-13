// TS-side declarations for changes-cell.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Row fields the changes-cell formatter reads (commit rows and the WIP row). */
export interface ChangesRow {
  files?: number | null
  insertions?: number | null
  deletions?: number | null
}

/** Localized words of the changes tooltip (i18n filesChangedUnit / changesTitleGap). */
export interface ChangesTitleWords {
  unit: string
  gap: string
}

export declare function changesTextOf(row: ChangesRow): string

export declare function changesTitleOf(row: ChangesRow, words?: ChangesTitleWords): string
