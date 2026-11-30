// TC-009 row view model (REQ-009): commit rows and the WIP virtual row collapse into one shape the
// table renders, with ahead/behind, worktree and isHead resolved here instead of inside JSX.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowsOf, toRowVM } from '../src/state/rows.mjs'

/** Minimal commit row as worker graph.load returns it. */
function commit(sha, overrides = {}) {
  return {
    sha,
    parents: [],
    refs: [],
    message: `msg ${sha}`,
    author: 'A',
    email: 'a@example.com',
    date: '2026-11-01T10:20:00+08:00',
    statistics: { files: 2, insertions: 1, deletions: 0 },
    ...overrides
  }
}

/** Minimal wip.status answer. */
const WIP = {
  files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false }],
  summary: { add: 0, mod: 1, del: 0 },
  lineStats: { insertions: 7, deletions: 3 },
  branchInfo: { head: 'h1', ahead: 2, behind: 1 }
}

test('TC-007-1 正常：提交行输出 statistics 的 files/insertions/deletions', () => {
  const vm = toRowVM(commit('c1'), {
    headSha: null,
    headBranch: null,
    worktreeByBranch: new Map(),
    repoBranch: null
  })
  assert.equal(vm.files, 2)
  assert.equal(vm.insertions, 1)
  assert.equal(vm.deletions, 0)
  assert.equal('add' in vm, false, '旧的 add 字段已移除')
  assert.equal('mod' in vm, false)
  assert.equal('del' in vm, false)
})

test('TC-007-2 边界：WIP 行输出文件数与 lineStats；无 lineStats 时为 null', () => {
  const withStats = toRowVM(commit('WIP', { parents: ['h1'] }), {
    headSha: 'h1',
    headBranch: null,
    worktreeByBranch: new Map(),
    repoBranch: 'main',
    wip: WIP,
    wipLabel: 'Working changes'
  })
  assert.equal(withStats.files, 1)
  assert.equal(withStats.insertions, 7)
  assert.equal(withStats.deletions, 3)
  const noStats = toRowVM(commit('WIP', { parents: ['h1'] }), {
    headSha: 'h1',
    headBranch: null,
    worktreeByBranch: new Map(),
    repoBranch: 'main',
    wip: { ...WIP, lineStats: null },
    wipLabel: 'Working changes'
  })
  assert.equal(noStats.files, 1)
  assert.equal(noStats.insertions, null)
  assert.equal(noStats.deletions, null)
})

test('TC-007-3 异常：statistics 为 null 的提交行三项均为 null', () => {
  const vm = toRowVM(commit('c1', { statistics: null }), {
    headSha: null,
    headBranch: null,
    worktreeByBranch: new Map(),
    repoBranch: null
  })
  assert.equal(vm.files, null)
  assert.equal(vm.insertions, null)
  assert.equal(vm.deletions, null)
})

test('TC-009-1 正常：CommitRow → TableRowVM 字段齐全（ahead/behind/worktree/isHead）', () => {
  const vm = toRowVM(commit('c1'), {
    headSha: 'c1',
    headBranch: { name: 'main', sha: 'c1', isHead: true, ahead: 3, behind: 1, worktree: '/w' },
    worktreeByBranch: new Map([['main', '/w'], ['feat', '/w2']]),
    repoBranch: 'main'
  })
  assert.equal(vm.kind, 'commit')
  assert.equal(vm.sha, 'c1')
  assert.equal(vm.datetime, '2026/11/01 10:20')
  assert.equal(vm.isHead, true)
  assert.equal(vm.ahead, 3)
  assert.equal(vm.behind, 1)
  assert.equal(vm.worktree, null, 'c1 的 refs 无本地分支 → 无工作树标记')
  const feat = toRowVM(commit('c2', { refs: ['HEAD -> feat'] }), {
    headSha: 'c1',
    headBranch: null,
    worktreeByBranch: new Map([['feat', '/w2']]),
    repoBranch: 'main'
  })
  assert.equal(feat.worktree, '/w2', 'HEAD -> x 箭头形式按分支名匹配工作树')
})

test('TC-009-2 边界：WIP 虚拟行 sha 为 WIP 且不参与 refs 分类', () => {
  const vm = toRowVM(commit('WIP', { parents: ['h1'] }), {
    headSha: 'h1',
    headBranch: null,
    worktreeByBranch: new Map(),
    repoBranch: 'main',
    wip: WIP,
    wipLabel: 'Working changes'
  })
  assert.equal(vm.kind, 'wip')
  assert.equal(vm.sha, 'WIP')
  assert.equal(vm.message, 'Working changes')
  assert.deepEqual(vm.refs, ['main'])
  assert.equal(vm.files, 1)
  assert.equal(vm.insertions, 7)
  assert.equal(vm.ahead, 2)
  assert.equal(vm.behind, 1)
})

test('TC-009-3 异常：缺失 date 时 formatDatetime 返回原值不抛错', () => {
  const vm = toRowVM(commit('c3', { date: '' }), {
    headSha: null,
    headBranch: null,
    worktreeByBranch: new Map(),
    repoBranch: null
  })
  assert.equal(vm.datetime, '')
  assert.equal(vm.isHead, false)
  assert.equal(vm.ahead, null)
})

test('TC-009 附带：rowsOf 组装整页（WIP 行置顶，未知 sha 跳过）', () => {
  const rows = rowsOf([commit('c1', { refs: ['main'] }), commit('c2')], {
    headSha: 'c1',
    branchList: [{ name: 'main', sha: 'c1', isHead: true, ahead: 0, behind: 0, worktree: null }],
    repoBranch: 'main',
    wip: WIP,
    wipVisible: true,
    wipLabel: 'Working changes'
  })
  assert.equal(rows.length, 3)
  assert.equal(rows[0].kind, 'wip')
  assert.equal(rows[1].sha, 'c1')
  assert.equal(rows[1].isHead, true)
  assert.equal(rows[2].sha, 'c2')
  const noWip = rowsOf([commit('c1')], {
    headSha: 'c1',
    branchList: [],
    repoBranch: 'main',
    wip: WIP,
    wipVisible: false,
    wipLabel: 'Working changes'
  })
  assert.equal(noWip.length, 1)
})
