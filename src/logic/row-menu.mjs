// Row context-menu model (plan DP-20261201-11 §6.2.3 item 2): the grouped items the row menu
// renders, filtered by the panel facts. Pure data so node --test covers every visibility rule; the
// view only maps ids to localized labels. Write items need the workspace root repository (the host
// write methods carry no repoPath), copies work everywhere.
import { copyBranchLabelOf } from './refs-cell.mjs'

/** Tag ref decoration prefix (the same one the refs cell classifies). */
const TAG = 'tag: '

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
  }
  const refs = []
  if (writes) {
    refs.push({ id: 'createBranch', disabled: ctx.busy }, { id: 'switchBranch', disabled: ctx.busy })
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
