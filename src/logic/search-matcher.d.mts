// TS-side declarations for search-matcher.mjs (used by tsc -p .; the runtime loads the .mjs directly).

/** Search match field. */
export type SearchField = 'message' | 'author' | 'sha'

/** parseSearchInput return. */
export interface ParsedSearch {
  field: SearchField
  text: string
}

export interface CompiledSearch extends ParsedSearch {
  test: (value: string) => boolean
}

export declare function parseSearchInput(raw: string): ParsedSearch

export declare function compileSearch(raw: string): CompiledSearch

export declare function workerSearchFields(field: SearchField): Array<'message' | 'author'> | null
