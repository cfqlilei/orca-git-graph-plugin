// TS-side declarations for diff-parse.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Hunk header line-number range. */
export interface HunkRange {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
}

/** Start line-number options (from the hunk header; default 1). */
export interface LineStarts {
  oldStart?: number
  newStart?: number
}

/** Side-by-side row pair. */
export interface AlignedRow {
  kind: 'ctx' | 'mod' | 'del' | 'add'
  oldLine: number | null
  newLine: number | null
  oldText: string | null
  newText: string | null
}

/** Inline row. */
export interface FlatRow {
  kind: 'ctx' | 'del' | 'add'
  oldLine: number | null
  newLine: number | null
  text: string
}

export declare function parseHunkHeader(header: string): HunkRange | null

export declare function alignHunkLines(lines: string[], opts?: LineStarts): AlignedRow[]

export declare function flattenHunkLines(lines: string[], opts?: LineStarts): FlatRow[]
