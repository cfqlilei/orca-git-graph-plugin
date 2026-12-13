// Search matcher (plan §6.2.3 search and branch filtering, TC-012).
// The worker side only supports the message(--grep)/author(--author) mappings; sha has no git
// filter counterpart and goes through panel-local filtering.

/** Supported field prefixes → match field. */
const FIELD_PREFIXES = {
  'author:': 'author',
  'sha:': 'sha',
  'message:': 'message'
}

/**
 * Parse the search input: a leading field prefix selects the match field, the rest is the keyword.
 * @param {string} raw raw input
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

export function compileSearch(raw) {
  const { field, text } = parseSearchInput(raw)
  const needle = text.toLowerCase()
  return { field, text, test: (value) => value.toLowerCase().includes(needle) }
}

/**
 * Match field → the search.fields parameter of worker graph.load.
 * @param {'message'|'author'|'sha'} field match field
 * @returns {Array<'message'|'author'>|null} sha has no git filter counterpart, returns null (no search parameter sent)
 */
export function workerSearchFields(field) {
  if (field === 'message' || field === 'author') {
    return [field]
  }
  return null
}
