// Searchable picker filter (DP-20261201-03 REQ-003): the branch and repository dropdowns hold their
// full option lists in the panel state, so filtering is one local, pure computation shared by both.

/**
 * Filter picker options by a free-text query: the query is trimmed and compared lower-case against
 * each option's label or value (containment); an empty query keeps every option in render order.
 * Options without a match are dropped, so an empty result means "no matches".
 * @param {Array<{value: string, label: string}>} options picker options in render order
 * @param {string} query free-text query from the picker's search input
 * @returns {Array<{value: string, label: string}>} matching options in their original order
 */
export function filterOptions(options, query) {
  const needle = query.trim().toLowerCase()
  if (needle === '') {
    return options
  }
  return options.filter(
    (option) => option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle)
  )
}
