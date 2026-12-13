// A missing count stays missing: the text never invents a zero the host did not report.

/** Whether a value is a usable count (a finite number). */
function isCount(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Changes-column text of one row: the file count alone, `''` when no file count is known.
 * @param {{files?: number | null, insertions?: number | null, deletions?: number | null}} row
 * @returns {string}
 */
export function changesTextOf(row) {
  return isCount(row.files) ? String(row.files) : ''
}

/**
 * Tooltip of the changes cell: `'{files} files changed, +{insertions} -{deletions}'` when every
 * count is known, the file-count line alone when the host reported no line statistics, and `''`
 * when the file count itself is unknown (there is nothing the tooltip could add).
 * @param {{files?: number | null, insertions?: number | null, deletions?: number | null}} row
 * @param {{unit: string, gap: string}} [words] localized 'files changed' unit and separator
 * @returns {string}
 */
export function changesTitleOf(row, words) {
  if (!isCount(row.files)) {
    return ''
  }
  const head = words ? `${row.files} ${words.unit}` : String(row.files)
  if (!isCount(row.insertions) || !isCount(row.deletions)) {
    return head
  }
  return `${head}${words?.gap ?? ' '}+${row.insertions} -${row.deletions}`
}
