// TC-015 picker filter (DP-20261201-03 REQ-003): the branch and repository pickers filter their
// already-loaded option lists locally, over the label or the value, case-insensitively, keeping
// the render order (the lists are fully in the panel state, so no request is involved).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterOptions } from '../src/logic/option-filter.mjs'

/** Branch-picker-shaped options: the two fixed entries plus one long branch name. */
const OPTIONS = [
  { value: 'all', label: 'All branches' },
  { value: 'main', label: 'main · HEAD' },
  { value: 'feature/very-long-branch-name', label: 'feature/very-long-branch-name' }
]

test('TC-015-1 正常：空查询返回全部选项并保持原顺序', () => {
  assert.deepEqual(filterOptions(OPTIONS, ''), OPTIONS)
  assert.deepEqual(
    filterOptions(OPTIONS, '').map((option) => option.value),
    ['all', 'main', 'feature/very-long-branch-name']
  )
})

test('TC-015-2 边界：查询去空格且大小写不敏感，匹配 label 或 value', () => {
  assert.deepEqual(
    filterOptions(OPTIONS, '  MAIN  ').map((option) => option.value),
    ['main'],
    '大小写不敏感 + 两端空白忽略'
  )
  assert.deepEqual(
    filterOptions(OPTIONS, 'head').map((option) => option.value),
    ['main'],
    'label 的后缀也参与匹配'
  )
  assert.deepEqual(
    filterOptions(OPTIONS, 'very-long').map((option) => option.value),
    ['feature/very-long-branch-name'],
    'value 与 label 同名的长分支命中'
  )
  assert.deepEqual(
    filterOptions(OPTIONS, 'branch').map((option) => option.value),
    ['all', 'feature/very-long-branch-name'],
    '多个命中保持原顺序'
  )
})

test('TC-015-3 异常：无匹配返回空数组，纯空白查询等同空查询', () => {
  assert.deepEqual(filterOptions(OPTIONS, 'nope'), [])
  assert.deepEqual(filterOptions(OPTIONS, '   '), OPTIONS, '纯空白查询不去过滤')
  assert.deepEqual(filterOptions([], 'main'), [], '空选项列表返回空数组')
})
