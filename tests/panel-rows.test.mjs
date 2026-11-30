// TC-009/TC-004 row view model (REQ-005 / REQ-009): commit rows and the WIP virtual row collapse
// into one shape the table renders, with isHead resolved here instead of inside JSX.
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
  lineStats: { insertions: 7, deletions: 3 }
}

test('TC-007-1 正常：提交行输出 statistics 的 files/insertions/deletions', () => {
  const vm = toRowVM(commit('c1'), {
    headSha: null,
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
    repoBranch: 'main',
    wip: WIP,
    wipLabel: 'Working changes'
  })
  assert.equal(withStats.files, 1)
  assert.equal(withStats.insertions, 7)
  assert.equal(withStats.deletions, 3)
  const noStats = toRowVM(commit('WIP', { parents: ['h1'] }), {
    headSha: 'h1',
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
    repoBranch: null
  })
  assert.equal(vm.files, null)
  assert.equal(vm.insertions, null)
  assert.equal(vm.deletions, null)
})

test('TC-004-1 正常：WIP 行 refs 为当前分支，行模型不再含 ahead/behind/worktree 字段', () => {
  const vm = toRowVM(commit('WIP', { parents: ['h1'] }), {
    headSha: 'h1',
    repoBranch: 'main',
    wip: WIP,
    wipLabel: 'Working changes'
  })
  assert.equal(vm.kind, 'wip')
  assert.equal(vm.sha, 'WIP')
  assert.equal(vm.message, 'Working changes')
  assert.deepEqual(vm.refs, ['main'])
  assert.equal(vm.isHead, false, 'WIP 行不标 isHead')
  for (const field of ['ahead', 'behind', 'worktree']) {
    assert.equal(field in vm, false, `行模型不再含 ${field} 字段`)
  }
})

test('TC-004-2 边界：repoBranch 为 null 时 WIP 行 refs 为空', () => {
  const vm = toRowVM(commit('WIP', { parents: ['h1'] }), {
    headSha: null,
    repoBranch: null,
    wip: WIP,
    wipLabel: 'Working changes'
  })
  assert.deepEqual(vm.refs, [], '游离 HEAD 的 WIP 行只显示 WIP 标记')
})

test('TC-004-3 异常：HEAD 箭头引用不再产出工作树路径与领先落后，isHead 由 HEAD sha 决定', () => {
  const vm = toRowVM(commit('c1', { refs: ['HEAD -> feat', 'feat'] }), {
    headSha: 'c1',
    repoBranch: 'main'
  })
  assert.equal(vm.kind, 'commit')
  assert.equal(vm.datetime, '2026/11/01 10:20')
  assert.equal(vm.isHead, true)
  assert.equal('worktree' in vm, false, '工作树字段已删除')
  assert.equal('ahead' in vm, false)
  assert.equal('behind' in vm, false)
})

test('TC-009 附带：rowsOf 组装整页（WIP 行置顶，无需 branchList）', () => {
  const rows = rowsOf([commit('c1', { refs: ['main'] }), commit('c2')], {
    headSha: 'c1',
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
    repoBranch: 'main',
    wip: WIP,
    wipVisible: false,
    wipLabel: 'Working changes'
  })
  assert.equal(noWip.length, 1)
})
