// TS-side declarations for state/select.mjs (panel selectors, REQ-005 / REQ-007 / REQ-009).

export declare function colWidthOf(colWidths: Record<string, number>, colId: string, widthScale: number): number

export declare function graphColumnWidth(laneCount: number, slotPx: number): number

export declare function refsAuxPx(row: {
  ahead: number | null
  behind: number | null
  worktree: string | null
  extra?: number
}): number

export declare function searchParamOf(
  compiled: { ok: boolean; text?: string; field?: string },
  caseSensitive: boolean
): { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } | undefined

export declare function filterRowsBySearch<T extends { sha: string; message: string; author: string }>(
  rows: T[],
  compiled: { ok: boolean; text?: string; field?: string; test?: (value: string) => boolean }
): T[]

export declare function layoutInputOf(
  commits: Array<{ sha: string; parents: string[]; refs: string[] }>,
  ctx: { wipVisible: boolean; headSha: string | null }
): Array<{ sha: string; parents: string[]; refs: string[] }>

export declare function wipVisibleOf(wip: { files: unknown[] } | null, headSha: string | null): boolean

export declare function messageTextOf(message: string, opts: { fitWidth: number | null }): string
