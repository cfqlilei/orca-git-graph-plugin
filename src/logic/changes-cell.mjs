// Changes-cell text (DP-20261130-02 REQ-001, plan §6.2.3 item 1): one formatter shared by the
// cell render and the autofit measurement, so the column never disagrees with its own tooltip.
// A missing count stays missing: the text never invents a zero the host did not report.

/** Whether a value is a usable count (a finite number). */
function isCount(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Changes-column text of one row:
 * `''` when no count is known, `'{files}'` when the line counts are unknown or both zero,
 * `'{files} +{insertions} -{deletions}'` when all three are known, and
 * `'+{insertions} -{deletions}'` when the file count alone is unknown.
 * @param {{files?: number | null, insertions?: number | null, deletions?: number | null}} row
 * @returns {string}
 */
export function changesTextOf(row) {
  const files = isCount(row.files) ? row.files : null
  const hasLines = isCount(row.insertions) && isCount(row.deletions)
  if (files === null) {
    return hasLines ? `+${row.insertions} -${row.deletions}` : ''
  }
  if (!hasLines || (row.insertions === 0 && row.deletions === 0)) {
    return String(files)
  }
  return `${files} +${row.insertions} -${row.deletions}`
}
