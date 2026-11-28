// Search matcher (plan §6.2.3 search and branch filtering, TC-012).
// Duty: parse the field prefix of the search input (author:/sha:/message:) and compile a match
// function per the case/regex toggles; an invalid regex returns an error object (nothing
// uncaught is thrown — the panel uses it for the red-frame hint and request interception).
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

/**
 * Compile the search condition into a match function.
 * @param {string} raw raw input (with optional field prefix)
 * @param {{caseSensitive?: boolean, regex?: boolean}} opts toggles
 * @returns {{ok: true, field: 'message'|'author'|'sha', text: string, test: (value: string) => boolean}
 *   | {ok: false, error: string}} an invalid regex returns ok:false (no throw)
 */
export function compileSearch(raw, opts = {}) {
  const { field, text } = parseSearchInput(raw)
  // An empty keyword matches everything (clearing the search box restores the full view)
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
