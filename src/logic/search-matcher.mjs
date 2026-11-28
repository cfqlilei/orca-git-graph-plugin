// 搜索匹配器（方案 §6.2.3 搜索与分支过滤，TC-012）。
// 职责：解析搜索输入的字段前缀（author:/sha:/message:），按大小写/正则开关编译匹配函数；
// 非法正则返回错误对象（不抛未捕获，面板据此红框提示并拦截请求）。
// worker 侧仅支持 message(--grep)/author(--author) 映射，sha 无 git 过滤对应，走面板本地过滤。

/** 支持的字段前缀 → 匹配字段。 */
const FIELD_PREFIXES = {
  'author:': 'author',
  'sha:': 'sha',
  'message:': 'message'
}

/**
 * 解析搜索输入：行首字段前缀拆出匹配字段，其余为关键字。
 * @param {string} raw 原始输入
 * @returns {{field: 'message'|'author'|'sha', text: string}}
 */
export function parseSearchInput(raw) {
  for (const [prefix, field] of Object.entries(FIELD_PREFIXES)) {
    if (raw.startsWith(prefix)) {
      return { field, text: raw.slice(prefix.length) }
    }
  }
  return { field: 'message', text: raw }
}

/**
 * 编译搜索条件为匹配函数。
 * @param {string} raw 原始输入（含可选字段前缀）
 * @param {{caseSensitive?: boolean, regex?: boolean}} opts 开关
 * @returns {{ok: true, field: 'message'|'author'|'sha', text: string, test: (value: string) => boolean}
 *   | {ok: false, error: string}} 非法正则返回 ok:false（不抛出）
 */
export function compileSearch(raw, opts = {}) {
  const { field, text } = parseSearchInput(raw)
  // 空关键字匹配一切（清空搜索框恢复全量视图）
  if (text === '') {
    return { ok: true, field, text, test: () => true }
  }
  if (opts.regex) {
    try {
      const re = new RegExp(text, opts.caseSensitive ? '' : 'i')
      return { ok: true, field, text, test: (value) => re.test(value) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
  if (opts.caseSensitive) {
    return { ok: true, field, text, test: (value) => value.includes(text) }
  }
  const needle = text.toLowerCase()
  return { ok: true, field, text, test: (value) => value.toLowerCase().includes(needle) }
}

/**
 * 匹配字段 → worker graph.load 的 search.fields 参数。
 * @param {'message'|'author'|'sha'} field 匹配字段
 * @returns {Array<'message'|'author'>|null} sha 无 git 过滤对应返回 null（不发 search 参数）
 */
export function workerSearchFields(field) {
  if (field === 'message' || field === 'author') {
    return [field]
  }
  return null
}
