// Commit-box rules (DP-20261208-02 §6.2.2): the WIP commit box renders only where the host offers
// `git.commit`, the submit button waits for a trimmed message plus at least one row, and an empty
// index with changed rows commits through one automatic stage of every changed path. Pure rules so
// node --test covers them; the view only renders.

/**
 * Commit-box state from the WIP row counts and the in-flight flags.
 * @param {{stagedCount: number, changesCount: number, text: string, busy: boolean, commitSupported: boolean}} input
 *   staged/changes row counts, the message text, the write gate and the host commit capability
 * @returns {{visible: boolean, canCommit: boolean, needsStageFirst: boolean}} visibility (the caller
 *   guarantees the WIP selection), submit gating and whether the commit must stage all changes first
 */
export function commitBoxOf({ stagedCount, changesCount, text, busy, commitSupported }) {
  const visible = commitSupported === true
  const hasRows = stagedCount > 0 || changesCount > 0
  // Generation never blocks the submit button: it only disables its own icon (the message can be
  // typed while the host generates one).
  const canCommit = busy !== true && hasRows && typeof text === 'string' && text.trim() !== ''
  const needsStageFirst = stagedCount === 0 && changesCount > 0
  return { visible, canCommit, needsStageFirst }
}

export function commitMessageRows(text) {
  const scanLength = Math.min(text.length, 64 * 1024)
  let rows = 1
  for (let index = 0; index < scanLength && rows < 12; index++) {
    if (text[index] === '\n') rows++
  }
  return Math.max(2, rows)
}
