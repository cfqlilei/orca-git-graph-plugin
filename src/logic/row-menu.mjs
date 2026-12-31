// Row context-menu model (plan DP-20261201-11 §6.2.3 item 2): the grouped items the row menu
// renders, filtered by the panel facts. Pure data so node --test covers every visibility rule; the
// view only maps ids to localized labels.
import { copyBranchLabelOf, primaryRefOf } from './refs-cell.mjs'

/** Tag ref decoration prefix (the same one the refs cell classifies). */
const TAG = 'tag: '

/**
 * Local branch the row menu may switch to (DP-20261221-03): the row's own local-branch primary
 * badge when the menu was opened from that badge, or the expanded ref right-clicked otherwise.
 * Current branch, tags, remote-tracking refs and names outside the repository's local branch set
 * resolve to null.
 * @param {{kind: string, refs: string[]}} row table row view model
 * @param {object} ctx panel facts
 * @param {ReadonlySet<string>} ctx.localBranches local branch names of the repository
 * @param {boolean} [ctx.fromBadge] whether the menu was opened from the primary badge
 * @param {string | null} [ctx.targetRef] expanded ref right-clicked
 * @param {string | null} [ctx.currentBranch] checked-out branch of the selected repository
 * @returns {string | null}
 */
export function switchTargetOf(row, ctx) {
  let candidate = null
  if (ctx.fromBadge === true) {
    const primary = primaryRefOf(row.refs, ctx.localBranches)
    if (primary !== null && (primary.kind === 'head' || primary.kind === 'branch')) {
      candidate = primary.label
    }
  } else if (typeof ctx.targetRef === 'string' && ctx.targetRef !== '') {
    candidate = ctx.targetRef
  }
  if (candidate === null || !ctx.localBranches.has(candidate)) {
    return null
  }
  if (candidate === (ctx.currentBranch ?? null)) {
    return null
  }
  return candidate
}

/**
 * The grouped item list one commit row's context menu renders.
 * @param {{kind: string, sha: string, refs: string[]}} row table row view model
 * @param {object} ctx panel facts
 * @param {boolean} ctx.rootRepo whether the selected repository is the workspace root ('' key)
 * @param {boolean} ctx.hasRemote whether the selected repository has a remote address
 * @param {boolean} ctx.hasWorkspacePath whether the focused workspace path is loaded
 * @param {boolean} ctx.busy whether one write action is in flight
 * @param {boolean} ctx.writeSupported whether the host offers the write surface
 * @param {ReadonlySet<string>} ctx.localBranches local branch names of the repository (ref classification)
 * @param {string | null} [ctx.targetRef] expanded ref right-clicked: the copy-branch rule reads it instead of the row refs
 * @param {boolean} [ctx.fromBadge] primary badge right-clicked: switchTargetOf reads the row's primary badge
 * @param {string | null} [ctx.currentBranch] checked-out branch of the selected repository
 * @returns {Array<Array<{id: string, disabled?: boolean}>> | null} groups in fixed order (empty
 *   groups omitted); null for the WIP row, which carries no commit of its own
 */
export function rowMenuOf(row, ctx) {
  if (row.kind !== 'commit') {
    return null
  }
  const groups = []
  const writes = ctx.rootRepo && ctx.writeSupported
  if (writes) {
    groups.push([
      { id: 'fetch', disabled: ctx.busy },
      { id: 'pull', disabled: ctx.busy }
    ])
  } else if (ctx.writeSupported && ctx.fetchRepositorySupported) {
    groups.push([{ id: 'fetch', disabled: ctx.busy }])
  }
  const refs = []
  if (writes) {
    refs.push({ id: 'createBranch', disabled: ctx.busy }, { id: 'switchBranch', disabled: ctx.busy })
    if (switchTargetOf(row, ctx) !== null) {
      refs.push({ id: 'switchToBranch', disabled: ctx.busy })
    }
  }
  // An expanded-ref right-click names its own ref; otherwise the row's refs decide.
  const branchRefs = typeof ctx.targetRef === 'string' && ctx.targetRef !== '' ? [ctx.targetRef] : row.refs
  if (copyBranchLabelOf(branchRefs, ctx.localBranches) !== null) {
    refs.push({ id: 'copyBranch' })
  }
  if (row.refs.some((ref) => ref.startsWith(TAG))) {
    refs.push({ id: 'copyTag' })
  }
  // Only commit rows reach this point (the WIP row returned above): its sha is the full commit id.
  refs.push({ id: 'copySha' })
  groups.push(refs)
  const addresses = []
  if (ctx.hasRemote) {
    addresses.push({ id: 'copyRemote' })
  }
  if (ctx.hasWorkspacePath) {
    addresses.push({ id: 'copyPath' })
  }
  groups.push(addresses)
  return groups.filter((group) => group.length > 0)
}
