// TS-side declarations for table-metrics.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Column-width preset (drag-resize replacement, D-009). */
export type WidthPreset = 'compact' | 'normal' | 'wide'

/** Columns carrying a dedicated minimum width. */
export type MetricColId = 'refs' | 'message' | 'author' | 'datetime' | 'sha' | 'changes'

export declare const MIN_COL_PX: number
export declare const COL_IDS: MetricColId[]
export declare const MIN_WIDTHS: Record<MetricColId, number>
export declare const BASE_WIDTHS: Record<Exclude<MetricColId, 'message'>, number>
export declare const WIDTH_PRESETS: Record<WidthPreset, number>
/** Handle-slot width (px): first-class grid cell shared by all three row skeletons. */
export declare const HANDLE_SLOT_PX: number
/** Approximate per-character width (px) of the refs badge text (acceptance fixes REQ-001). */
export declare const CHAR_PX: number
/** Badge budget in width units at a given effective column width (REQ-001, DP-07). */
export declare function badgeCharBudget(widthPx: number): number
/** Width reserved by the refs cell auxiliary elements (px, DP-20261129-09 REQ-004). */
export declare const REFS_AUX_PX: { more: number; worktree: number; aheadBehind: number; gap: number }
/** Badge budget after the auxiliary reservation, clamped at zero (DP-20261129-09 REQ-004). */
export declare function refsBadgeBudget(widthPx: number, auxPx: number): number
/** Conservative message button text cap while the message column grows (R-104 fix, DP-07). */
export declare const MESSAGE_CHAR_MAX: number
export declare function scalePx(base: number, scale: number, min?: number): number
export declare function formatDatetime(iso: string): string
