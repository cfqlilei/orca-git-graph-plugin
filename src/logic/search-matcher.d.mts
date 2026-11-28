// TS-side declarations for search-matcher.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Search match field. */
export type SearchField = 'message' | 'author' | 'sha'

/** parseSearchInput return. */
export interface ParsedSearch {
  field: SearchField
  text: string
}

/** compileSearch compile options. */
export interface SearchOptions {
  caseSensitive?: boolean
  regex?: boolean
}

/** Successful compile shape. */
export interface CompiledSearch {
  ok: true
  field: SearchField
  text: string
  test: (value: string) => boolean
}

/** Failed compile shape (invalid regex, no throw). */
export interface SearchCompileError {
  ok: false
  error: string
}

export declare function parseSearchInput(raw: string): ParsedSearch

export declare function compileSearch(
  raw: string,
  opts?: SearchOptions
): CompiledSearch | SearchCompileError

export declare function workerSearchFields(field: SearchField): Array<'message' | 'author'> | null
