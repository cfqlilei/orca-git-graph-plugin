// Commit-history header metadata (DP-20261221-02 UI-005 / UI-006): the selected commit's short
// SHA text and the current checked-out branch display/copy facts, as a pure function so node
// --test covers every boundary (detached HEAD, WIP selection, no selection).

/** Short SHA length shown in the commit-history header (matches the SHA column and lower region). */
const SHORT_SHA_LEN = 7

/**
 * Header metadata of the upper region.
 * @param {{selectedSha?: string | null, repoBranch?: string | null}} facts selected commit SHA
 *   (full commit id, 'WIP' or null) and the checked-out branch of the selected repository
 * @returns {{shaText: string | null, shaTitle: string | null, branchText: string, branchCopyable: boolean, branchValue: string | null}}
 *   shaText is the 7-char short SHA / 'WIP' / null when nothing is selected; branchText is the
 *   branch name or 'HEAD' when detached; branchValue is the copy text (null when not copyable)
 */
export function regionHeadMetaOf({ selectedSha, repoBranch } = {}) {
  let shaText = null
  let shaTitle = null
  if (typeof selectedSha === 'string' && selectedSha !== '') {
    if (selectedSha === 'WIP') {
      shaText = 'WIP'
      shaTitle = 'WIP'
    } else {
      shaText = selectedSha.slice(0, SHORT_SHA_LEN)
      shaTitle = selectedSha
    }
  }
  const branch = typeof repoBranch === 'string' ? repoBranch.trim() : ''
  if (branch !== '') {
    return { shaText, shaTitle, branchText: branch, branchCopyable: true, branchValue: branch }
  }
  return { shaText, shaTitle, branchText: 'HEAD', branchCopyable: false, branchValue: null }
}
