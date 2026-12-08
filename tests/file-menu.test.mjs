// TC-003 file-row context menu (REQ-006): the grouped item list one changed-file row offers,
// filtered by the row's area, the conflict flag and the host's staging capability. Pure data so
// node --test covers every visibility rule; the view only maps ids to localized labels.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileMenuOf } from '../src/logic/file-menu.mjs'

/** Menu ids of one answer, flattened in render order. */
function idsOf(groups) {
  return groups.flat().map((item) => item.id)
}

/** The host offers staging and the row is not conflicted. */
const STAGE_OK = { stageSupported: true, conflicted: false }

test('TC-003-1 正常：unstaged 行 → 打开更改 / 暂存 / 撤回 / 复制相对路径', () => {
  const groups = fileMenuOf({ path: 'a.txt', area: 'unstaged' }, STAGE_OK)
  assert.deepEqual(idsOf(groups), ['openChanges', 'stage', 'discard', 'copyPath'])
})

test('TC-003-2 边界：staged 行给取消暂存而非暂存；untracked 行给暂存与撤回', () => {
  assert.deepEqual(idsOf(fileMenuOf({ path: 'a.txt', area: 'staged' }, STAGE_OK)), [
    'openChanges',
    'unstage',
    'copyPath'
  ])
  assert.deepEqual(idsOf(fileMenuOf({ path: 'new.txt', area: 'untracked' }, STAGE_OK)), [
    'openChanges',
    'stage',
    'discard',
    'copyPath'
  ])
})

test('TC-003-3 异常：conflicted 行或 stageSupported=false 只留打开更改与复制相对路径', () => {
  assert.deepEqual(
    idsOf(fileMenuOf({ path: 'c.txt', area: 'unstaged', conflicted: true }, { stageSupported: true, conflicted: true })),
    ['openChanges', 'copyPath']
  )
  assert.deepEqual(
    idsOf(fileMenuOf({ path: 'a.txt', area: 'unstaged' }, { stageSupported: false, conflicted: false })),
    ['openChanges', 'copyPath']
  )
})

test('边界：非 WIP 行（无 area）不含写项；未知 area 同样只读', () => {
  assert.deepEqual(idsOf(fileMenuOf({ path: 'a.txt' }, STAGE_OK)), ['openChanges', 'copyPath'])
  assert.deepEqual(idsOf(fileMenuOf({ path: 'a.txt', area: 'other' }, STAGE_OK)), ['openChanges', 'copyPath'])
})
