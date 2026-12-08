// WIP change grouping (REQ-001 / REQ-003, plan DP-20261208-01 §6.2.3): the wip.status file rows
// split into the staged and changes groups, plus the directory path aggregation the row and group
// actions send. Pure functions so node --test covers every rule; the view only renders the rows.

/** The staged side of one file (the index). */
const STAGED = 'staged'

/** The unstaged side of one tracked file (the working tree). */
const UNSTAGED = 'unstaged'

/** An untracked working-tree file (it only has a working-tree side). */
const UNTRACKED = 'untracked'

/**
 * One row's view model: the status letter of its side, the empty line-stat fields the commit rows
 * also carry (a working-tree row has no per-file stat), and the side the row belongs to.
 * @param {{path: string, staged?: string|null, unstaged?: string|null, untracked?: boolean, conflicted?: boolean}} file wip.status file row
 * @param {'staged'|'unstaged'|'untracked'} area side the row renders
 * @returns {{path: string, status: string, add: null, del: null, noStat: true, area: 'staged'|'unstaged'|'untracked', conflicted: boolean}}
 */
export function rowKindOf(file, area) {
  const status = area === STAGED ? (file.staged ?? 'M') : area === UNTRACKED ? 'A' : (file.unstaged ?? 'M')
  return { path: file.path, status, add: null, del: null, noStat: true, area, conflicted: file.conflicted === true }
}

/**
 * Split the WIP file rows into the two change groups: a file with a staged side yields a staged
 * row, a file with an unstaged side or the untracked flag yields a changes row, so one file can
 * appear in both groups. A row whose side fields are all absent (an older host's row) is a changed
 * row: it never throws and never lands in the staged group.
 * @param {Array<{path: string, staged?: string|null, unstaged?: string|null, untracked?: boolean, conflicted?: boolean}>} files wip.status file rows
 * @returns {{staged: Array<object>, changes: Array<object>}}
 */
export function groupsOf(files) {
  const staged = []
  const changes = []
  for (const file of files) {
    if (file.staged === undefined && file.unstaged === undefined && file.untracked === undefined) {
      changes.push(rowKindOf(file, UNSTAGED))
      continue
    }
    if (file.staged !== null && file.staged !== undefined) {
      staged.push(rowKindOf(file, STAGED))
    }
    if (file.untracked === true) {
      changes.push(rowKindOf(file, UNTRACKED))
    } else if (file.unstaged !== null && file.unstaged !== undefined) {
      changes.push(rowKindOf(file, UNSTAGED))
    }
  }
  return { staged, changes }
}

/**
 * Repository-relative paths one tree node stands for: every descendant file path of a directory
 * (tree order), the node's own path for a file. An empty directory names no paths.
 * @param {{kind: 'dir'|'file', path: string, children?: Array<object>}} node file-tree node
 * @returns {string[]}
 */
export function pathsUnder(node) {
  if (node.kind !== 'dir') {
    return [node.path]
  }
  const out = []
  /** Depth-first walk collecting the descendant file paths. */
  const walk = (nodes) => {
    for (const child of nodes) {
      if (child.kind === 'dir') {
        walk(child.children)
      } else {
        out.push(child.path)
      }
    }
  }
  walk(node.children)
  return out
}

/**
 * Group-head bulk action input: the paths of one change group's rows, in render order.
 * @param {Array<{path: string}>} rows group rows
 * @returns {string[]}
 */
export function groupPaths(rows) {
  return rows.map((row) => row.path)
}
