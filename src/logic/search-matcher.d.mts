// search-matcher.mjs 的 TS 侧声明（tsc -p . 用；运行时直接加载 .mjs）。

/** 搜索匹配字段。 */
export type SearchField = 'message' | 'author' | 'sha'

/** parseSearchInput 返回。 */
export interface ParsedSearch {
  field: SearchField
  text: string
}

/** compileSearch 编译选项。 */
export interface SearchOptions {
  caseSensitive?: boolean
  regex?: boolean
}

/** 编译成功形态。 */
export interface CompiledSearch {
  ok: true
  field: SearchField
  text: string
  test: (value: string) => boolean
}

/** 编译失败形态（非法正则，不抛出）。 */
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
