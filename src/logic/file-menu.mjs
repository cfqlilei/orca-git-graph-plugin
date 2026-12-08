// Changed-file row context menu (REQ-006, plan DP-20261208-01 §6.2.2): the grouped items one WIP
// file row offers, filtered by the row's side, the conflict flag and the host's staging capability.
// Pure data so node --test covers every visibility rule; the view maps ids to localized labels.

/** Write item ids of one row area: the staged side unstages, both working-tree sides stage. */
const WRITE_ITEMS = {
  staged: ['unstage'],
  unstaged: ['stage', 'discard'],
  untracked: ['stage', 'discard']
}

/**
 * The grouped item list one changed-file row's context menu renders: opening the diff, the staging
 * writes of the row's side, and copying the repository-relative path. A conflicted row or a host
 * without the staging surface keeps the read-only pair; a row with no area (a commit row) has no
 * write items either.
 * @param {{path: string, area?: string, conflicted?: boolean}} row file row view model
 * @param {{stageSupported: boolean, conflicted: boolean}} ctx panel facts (conflict of the row)
 * @returns {Array<Array<{id: string}>>} groups in fixed order (empty groups omitted)
 */
export function fileMenuOf(row, ctx) {
  const groups = [[{ id: 'openChanges' }]]
  const writes = ctx.stageSupported === true && ctx.conflicted !== true
  const items = writes && Array.isArray(WRITE_ITEMS[row.area]) ? WRITE_ITEMS[row.area] : []
  if (items.length > 0) {
    groups.push(items.map((id) => ({ id })))
  }
  groups.push([{ id: 'copyPath' }])
  return groups
}
