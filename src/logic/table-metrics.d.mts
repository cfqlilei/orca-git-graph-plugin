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
export declare function scalePx(base: number, scale: number, min?: number): number
export declare function formatDatetime(iso: string): string
