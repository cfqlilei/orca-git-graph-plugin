// diff-parse.mjs 的 TS 侧声明（tsc -p . 用；运行时直接加载 .mjs）。

/** hunk 头行号区间。 */
export interface HunkRange {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
}

/** 行号起算选项（取自 hunk 头；缺省 1）。 */
export interface LineStarts {
  oldStart?: number
  newStart?: number
}

/** side-by-side 行对。 */
export interface AlignedRow {
  kind: 'ctx' | 'mod' | 'del' | 'add'
  oldLine: number | null
  newLine: number | null
  oldText: string | null
  newText: string | null
}

/** inline 行。 */
export interface FlatRow {
  kind: 'ctx' | 'del' | 'add'
  oldLine: number | null
  newLine: number | null
  text: string
}

export declare function parseHunkHeader(header: string): HunkRange | null

export declare function alignHunkLines(lines: string[], opts?: LineStarts): AlignedRow[]

export declare function flattenHunkLines(lines: string[], opts?: LineStarts): FlatRow[]
