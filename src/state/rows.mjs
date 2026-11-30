// Row view models (REQ-009 / CMP-008, plan §6.2.3 table): commit rows and the WIP virtual row collapse
// into one shape the table renders. The components panel resolved ahead/behind, the worktree marker
// and the HEAD mark inside JSX; here they are pure data so node --test covers them.
import { formatDatetime } from '../logic/table-metrics.mjs'

/** 'HEAD -> ' arrow prefix (the worker expands the arrow form into the bare branch name too). */
const ARROW = 'HEAD -> '

/**
 * First worktree path among a row's local-branch refs (arrow form stripped; remote refs carry '/'
 * and never match a local branch name).
 * @param {string[]} refs raw refs decoration
 * @param {Map<string, string>} worktreeByBranch branch name → worktree root path
 * @returns {string | null}
 */
function worktreeOf(refs, worktreeByBranch) {
  for (const ref of refs) {
    const branch = ref.startsWith(ARROW) ? ref.slice(ARROW.length) : ref
    const worktree = worktreeByBranch.get(branch)
    if (worktree !== undefined) {
      return worktree
    }
  }
  return null
}

/**
 * One commit/WIP row → table row view model.
 * @param {object} commit CommitRow-shaped entry (WIP row: sha 'WIP', parents [head])
 * @param {object} ctx resolution context
 * @param {string | null} ctx.headSha HEAD sha of the selected repository
 * @param {{sha: string, ahead: number | null, behind: number | null} | null} ctx.headBranch checked-out branch
 * @param {Map<string, string>} ctx.worktreeByBranch worktree mapping
 * @param {string | null} ctx.repoBranch current branch of the repository (WIP row refs)
 * @param {object | null} [ctx.wip] wip.status answer (WIP row only)
 * @param {string} [ctx.wipLabel] localized WIP row message
 * @returns {object} TableRowVM
 */
export function toRowVM(commit, ctx) {
  const isWip = commit.sha === 'WIP'
  const refs = isWip ? (ctx.repoBranch ? [ctx.repoBranch] : []) : commit.refs
  const vm = {
    kind: isWip ? 'wip' : 'commit',
    sha: commit.sha,
    datetime: isWip ? '' : formatDatetime(commit.date ?? ''),
    refs,
    message: isWip ? (ctx.wipLabel ?? '') : commit.message,
    author: isWip ? '' : commit.author,
    // Change statistics: commit rows carry the host's per-commit numbers, the WIP row its status sum
    files: isWip ? (ctx.wip?.files.length ?? null) : (commit.statistics?.files ?? null),
    insertions: isWip ? (ctx.wip?.lineStats?.insertions ?? null) : (commit.statistics?.insertions ?? null),
    deletions: isWip ? (ctx.wip?.lineStats?.deletions ?? null) : (commit.statistics?.deletions ?? null),
    isHead: !isWip && ctx.headSha !== null && commit.sha === ctx.headSha,
    ahead: null,
    behind: null,
    worktree: worktreeOf(refs, ctx.worktreeByBranch)
  }
  if (isWip && ctx.wip?.branchInfo) {
    vm.ahead = ctx.wip.branchInfo.ahead
    vm.behind = ctx.wip.branchInfo.behind
  } else if (ctx.headBranch !== null && commit.sha === ctx.headBranch.sha) {
    vm.ahead = ctx.headBranch.ahead
    vm.behind = ctx.headBranch.behind
  }
  return vm
}

/**
 * Whole page → row list (WIP virtual row on top of HEAD when the worktree has changes).
 * @param {Array<object>} commits page rows in topological order
 * @param {object} ctx resolution context
 * @param {string | null} ctx.headSha HEAD sha
 * @param {Array<object>} ctx.branchList branches.list answer
 * @param {string | null} ctx.repoBranch current repository branch
 * @param {object | null} ctx.wip wip.status answer
 * @param {boolean} ctx.wipVisible whether the WIP virtual row is shown
 * @param {string} ctx.wipLabel localized WIP row message
 * @returns {Array<object>} row view models in render order
 */
export function rowsOf(commits, ctx) {
  const headBranch = ctx.branchList.find((branch) => branch.isHead) ?? null
  const worktreeByBranch = new Map(
    ctx.branchList.filter((branch) => branch.worktree !== null).map((branch) => [branch.name, branch.worktree])
  )
  const shared = {
    headSha: ctx.headSha,
    headBranch,
    worktreeByBranch,
    repoBranch: ctx.repoBranch,
    wip: ctx.wip,
    wipLabel: ctx.wipLabel
  }
  const rows = []
  if (ctx.wipVisible) {
    rows.push(toRowVM({ sha: 'WIP', parents: [ctx.headSha ?? ''], refs: [] }, shared))
  }
  for (const commit of commits) {
    rows.push(toRowVM(commit, shared))
  }
  return rows
}
