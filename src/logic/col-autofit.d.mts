// TS-side declarations for col-autofit.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Previous press record for double-press pairing. */
export interface LastPress {
  colId: string
  time: number
}

export declare const DOUBLE_PRESS_MS: number
export declare const AUTOFIT_MAX_PX: number
export declare const AUTOFIT_PADDING_PX: number
/** Maximum column width a pointer drag or an arrow-key press may reach (px). */
export declare const MAX_COL_PX: number
/** Arrow-key resize step (px). */
export declare const RESIZE_KEY_STEP_PX: number
export declare function autofitWidth(rows: Array<Record<string, string>>, colId: string): number
export declare function isDoubleClick(last: LastPress | null, now: number, colId: string): boolean
/** Column left of the one whose right-edge handle was double-pressed (null for the first column). */
export declare function leftColumnOf<T extends string>(cols: ReadonlyArray<T>, colId: T): T | null
export declare function resizeWidth(startPx: number, deltaPx: number, minPx: number): number
