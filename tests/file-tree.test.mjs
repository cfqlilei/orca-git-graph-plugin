// TC-009 file-tree grouping (REQ-009): the changed-file tree the components FileTree built inside
// JSX, now a pure module — grouping, sorting, collapse flattening, list order and stat text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildFileTree,
  countTreeRows,
  fileStatText,
  lineTotals,
  flattenFiles,
  flattenVisible,
  statusTone
} from '../src/logic/file-tree.mjs'

/** Entry fixture. */
function entry(path, status = 'M', add = 1, del = 0) {
  return { path, status, add, del }
}

test('TC-009-1 正常：按目录分组，目录在前、名称字典序', () => {
  const nodes = buildFileTree([entry('src/b.ts'), entry('a.txt'), entry('src/a.ts'), entry('lib/z.ts')])
  assert.deepEqual(nodes.map((node) => node.name), ['lib', 'src', 'a.txt'])
  const src = nodes.find((node) => node.name === 'src')
  assert.deepEqual(src.children.map((child) => child.name), ['a.ts', 'b.ts'])
  assert.equal(src.path, 'src')
  assert.equal(src.kind, 'dir')
})

test('TC-009-2 边界：折叠目录隐藏其后代，展开恢复', () => {
  const nodes = buildFileTree([entry('src/deep/a.ts'), entry('b.txt')])
  assert.equal(countTreeRows(nodes), 4)
  const all = flattenVisible(nodes, new Set())
  assert.deepEqual(all.map((row) => [row.node.name, row.depth]), [['src', 0], ['deep', 1], ['a.ts', 2], ['b.txt', 0]])
  const collapsed = flattenVisible(nodes, new Set(['src']))
  assert.deepEqual(collapsed.map((row) => row.node.name), ['src', 'b.txt'])
})

test('TC-009-3 异常：列表视图按全路径排序；空输入返回空数组', () => {
  const nodes = buildFileTree([entry('b/z.ts'), entry('a/y.ts')])
  assert.deepEqual(flattenFiles(nodes).map((file) => file.path), ['a/y.ts', 'b/z.ts'])
  assert.deepEqual(buildFileTree([]), [])
  assert.equal(countTreeRows([]), 0)
})

test('TC-009 附带：状态字母映射 tone 与单文件统计文本', () => {
  assert.equal(statusTone('A'), 'success')
  assert.equal(statusTone('M'), 'warning')
  assert.equal(statusTone('D'), 'danger')
  assert.equal(statusTone('R100'), 'accent')
  assert.equal(statusTone('T'), 'neutral')
  assert.equal(fileStatText(entry('a', 'M', 3, 1), 'Binary'), '+3 -1')
  assert.equal(fileStatText(entry('a', 'M', 0, 0), 'Binary'), '')
  assert.equal(fileStatText({ path: 'a', status: 'M', add: null, del: null }, 'Binary'), 'Binary')
  assert.equal(fileStatText({ path: 'a', status: 'M', add: null, del: null, noStat: true }, 'Binary'), '')
})

test('TC-009-6 边界：状态里的折叠未跟踪目录（路径以 / 结尾）显示目录名而不是空名', () => {
  // git status collapses an untracked directory to `? sub/`: a row whose last segment is empty.
  // It stays one row (its contents are unknown), but it must render as `sub/`, not as an empty name.
  const nodes = buildFileTree([entry('sub/', 'A'), entry('new.txt', 'A')])
  assert.deepEqual(flattenFiles(nodes).map((file) => file.path), ['new.txt', 'sub/'])
  const collapsed = nodes.find((node) => node.kind === 'file' && node.path === 'sub/')
  assert.equal(collapsed?.name, 'sub/')
})

test('TC-007 汇总完整的增删行对，保留真实零值', () => {
  assert.deepEqual(lineTotals([{ add: 3, del: 1 }, { add: 0, del: 2 }, { add: null, del: null }]), { add: 3, del: 3 })
  assert.deepEqual(lineTotals([{ add: 0, del: 0 }]), { add: 0, del: 0 })
  assert.equal(lineTotals([]), null)
  assert.equal(lineTotals([{ add: null, del: null }, { add: 1, del: null }, { add: NaN, del: 3 }]), null)
})
