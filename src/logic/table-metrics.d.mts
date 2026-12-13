// TS-side declarations for table-metrics.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Column-width preset (drag-resize replacement, D-009). */
export type WidthPreset = 'compact' | 'normal' | 'wide'

/** Columns carrying a dedicated minimum width. */
export type MetricColId = 'refs' | 'message' | 'author' | 'datetime' | 'sha' | 'changes'

export declare const MIN_COL_PX: number
export declare const COL_IDS: MetricColId[]
export declare const MIN_WIDTHS: Record<MetricColId, number>
/** Graph column shrink floor (px): the content scrolls horizontally below this width. */
export declare const GRAPH_MIN_PX: number
/** Graph column floor at a content width: never above the content width itself. */
export declare function graphWidthFloorOf(contentWidth: number): number
export declare const BASE_WIDTHS: Record<Exclude<MetricColId, 'message'>, number>
type TableWidths = { refs: number; graph: number; message: number | null; author?: number; datetime?: number; sha?: number; changes?: number }
export declare function fitTableWidths(available: number, widths: TableWidths, dragging?: keyof TableWidths): TableWidths
export declare const WIDTH_PRESETS: Record<WidthPreset, number>
/** Handle-slot width (px): first-class grid cell shared by all three row skeletons. */
export declare const HANDLE_SLOT_PX: number
/** Approximate per-character width (px) of the refs badge text (acceptance fixes REQ-001). */
export declare const CHAR_PX: number
/** Badge budget in width units at a given effective column width (REQ-001, DP-07). */
export declare function badgeCharBudget(widthPx: number): number
/** Conservative message button text cap while the message column grows (R-104 fix, DP-07). */
export declare const MESSAGE_CHAR_MAX: number
export declare function scalePx(base: number, scale: number, min?: number): number
export declare function formatDatetime(iso: string): string
