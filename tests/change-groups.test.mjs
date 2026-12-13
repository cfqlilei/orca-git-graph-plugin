// TC-001/TC-002 change grouping (REQ-001 / REQ-003): the WIP file list split into the staged and
// changes groups, the directory path aggregation the row/group actions send, and the row view model
// shared by both groups. Pure functions only: node --test covers them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupPaths, groupsOf, pathsUnder, rowKindOf } from '../src/logic/change-groups.mjs'
import { projectStatus } from '../worker/host-project.mjs'
import { buildFileTree } from '../src/logic/file-tree.mjs'

/** One wip.status file row: the sides a real answer carries, overridable per case. */
function wipFile(path, sides = {}) {
  return { path, staged: null, unstaged: null, untracked: false, conflicted: false, ...sides }
}

test('TC-001-1 正常：同一文件 staged 与 unstaged 两侧各成一行，组计数等于行数', () => {
  const groups = groupsOf([wipFile('a.txt', { staged: 'M', unstaged: 'M' })])
  assert.equal(groups.staged.length, 1)
  assert.equal(groups.changes.length, 1)
  assert.deepEqual(groups.staged[0], {
    path: 'a.txt',
    status: 'M',
    add: null,
    del: null,
    noStat: true,
    area: 'staged',
    conflicted: false
  })
  assert.deepEqual(groups.changes[0], {
    path: 'a.txt',
    status: 'M',
    add: null,
    del: null,
    noStat: true,
    area: 'unstaged',
    conflicted: false
  })
})

test('TC-001-2 边界：仅 untracked 落在 changes 组（A 状态）；无变更时两组皆空', () => {
  const groups = groupsOf([wipFile('new.txt', { untracked: true })])
  assert.deepEqual(groups.staged, [])
  assert.equal(groups.changes.length, 1)
  assert.equal(groups.changes[0].area, 'untracked')
  assert.equal(groups.changes[0].status, 'A')
  assert.deepEqual(groupsOf([]), { staged: [], changes: [] })
})

test('TC-001-3 异常：缺 area 的旧宿主行按 unstaged 处理且不抛错', () => {
  // An older host row carries no side fields (staged/unstaged/untracked): it is a changed row
  const groups = groupsOf([{ path: 'legacy.txt' }])
  assert.deepEqual(groups.staged, [])
  assert.deepEqual(
    groups.changes.map((row) => [row.path, row.area, row.status]),
    [['legacy.txt', 'unstaged', 'M']]
  )
})

test('边界：只暂存的文件只出一行 staged，不伪造 changes 行；冲突标记随行携带', () => {
  const groups = groupsOf([
    wipFile('staged-only.txt', { staged: 'A' }),
    wipFile('conflict.txt', { staged: 'M', unstaged: 'M', conflicted: true })
  ])
  assert.deepEqual(groups.staged.map((row) => [row.path, row.status]), [
    ['staged-only.txt', 'A'],
    ['conflict.txt', 'M']
  ])
  assert.deepEqual(groups.changes.map((row) => [row.path, row.conflicted]), [['conflict.txt', true]])
  assert.equal(groups.staged.find((row) => row.path === 'staged-only.txt').status, 'A')
})

test('边界：rowKindOf 按区域取状态字母，行统计留空', () => {
  assert.deepEqual(rowKindOf(wipFile('a', { staged: 'D' }), 'staged'), {
    path: 'a',
    status: 'D',
    add: null,
    del: null,
    noStat: true,
    area: 'staged',
    conflicted: false
  })
  assert.equal(rowKindOf(wipFile('u', { untracked: true }), 'untracked').status, 'A')
  assert.equal(rowKindOf(wipFile('m', { unstaged: 'T' }), 'unstaged').status, 'T')
})

test('TC-002-1 正常：目录节点聚合全部后代文件路径', () => {
  const nodes = buildFileTree([
    { path: 'src/a.ts', status: 'M', add: 1, del: 0 },
    { path: 'src/b.ts', status: 'M', add: 1, del: 0 },
    { path: 'root.txt', status: 'M', add: 1, del: 0 }
  ])
  const src = nodes.find((node) => node.kind === 'dir' && node.name === 'src')
  assert.deepEqual(pathsUnder(src), ['src/a.ts', 'src/b.ts'])
})

test('TC-002-2 边界：空目录返回空数组；嵌套目录各层聚合；路径含空格与中文', () => {
  assert.deepEqual(pathsUnder({ name: 'empty', path: 'empty', kind: 'dir', children: [] }), [])
  const nodes = buildFileTree([
    { path: '目录 空格/a b.txt', status: 'M', add: 1, del: 0 },
    { path: '目录 空格/深 层/c d.txt', status: 'M', add: 1, del: 0 }
  ])
  const top = nodes.find((node) => node.kind === 'dir')
  assert.deepEqual(pathsUnder(top), ['目录 空格/深 层/c d.txt', '目录 空格/a b.txt'])
  const deep = top.children.find((node) => node.kind === 'dir')
  assert.deepEqual(pathsUnder(deep), ['目录 空格/深 层/c d.txt'])
})

test('TC-002-3 异常：文件节点只返回自身路径，不递归', () => {
  const nodes = buildFileTree([{ path: 'a.txt', status: 'M', add: 1, del: 0 }])
  assert.deepEqual(pathsUnder(nodes[0]), ['a.txt'])
})

test('组头批量路径：groupPaths 按行序取路径，空组返回空数组', () => {
  const groups = groupsOf([
    wipFile('a.txt', { unstaged: 'M' }),
    wipFile('b.txt', { untracked: true })
  ])
  assert.deepEqual(groupPaths(groups.changes), ['a.txt', 'b.txt'])
  assert.deepEqual(groupPaths([]), [])
})

test('TC-006 保留同路径两侧独立统计，零与缺失不混淆', () => {
  const result = projectStatus({ entries: [
    { path: 'a', status: 'modified', area: 'staged', added: 4, removed: 0 },
    { path: 'a', status: 'modified', area: 'unstaged', added: 0, removed: 3 },
    { path: 'b', status: 'added', area: 'untracked', added: null, removed: null }
  ] })
  const { staged, changes } = groupsOf(result.files)
  assert.deepEqual(staged.map(({ add, del }) => [add, del]), [[4, 0]])
  assert.deepEqual(changes.map(({ add, del }) => [add, del]), [[0, 3], [null, null]])
  assert.ok(!staged[0].noStat && !changes[0].noStat && changes[1].noStat)
  assert.deepEqual(result.lineStats, { insertions: 4, deletions: 3 })
})
