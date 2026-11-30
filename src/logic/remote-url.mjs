// Remote selection rule for the footer (DP-20261201-01 §6.2.3): origin wins, otherwise the first
// remote in `.git/config` order; the view only decides whether the expand toggle is offered.

/**
 * The address the footer shows for one repository.
 * @param {Array<{name: string, url?: string}>} remotes host remotes in config order
 * @returns {string|null} origin's address when present, else the first address; null when none
 */
export function pickRemoteUrl(remotes) {
  return remotes.find((remote) => remote.name === 'origin')?.url ?? remotes[0]?.url ?? null
}

/**
 * Whether the footer renders the remote expand toggle. The controller stores null for every
 * "no remote" case (empty list, folder workspace, host without git.remotes).
 * @param {string|null} remoteUrl selected remote address
 * @returns {boolean}
 */
export function showRemoteToggle(remoteUrl) {
  return typeof remoteUrl === 'string' && remoteUrl !== ''
}
