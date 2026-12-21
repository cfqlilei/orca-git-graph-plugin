// DP-20261221-02 TC-006/TC-007 (REQ-005 / REQ-006): commit-history header metadata — the selected
// commit's 7-char short SHA (WIP marker, no selection) and the current-branch display/copy facts
// (detached HEAD shows HEAD and disables copy). Targets src/logic/region-head.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { regionHeadMetaOf } from '../src/logic/region-head.mjs'

const SHA = '0123456789abcdef0123456789abcdef01234567'

test('TC-006-1 正常：检出分支原样作为标题分支文本与复制值', () => {
  assert.deepEqual(regionHeadMetaOf({ selectedSha: null, repoBranch: 'feat/cfq/feat1' }), {
    shaText: null,
    shaTitle: null,
    branchText: 'feat/cfq/feat1',
    branchCopyable: true,
    branchValue: 'feat/cfq/feat1'
  })
})

test('TC-006-2 边界：分离 HEAD 显示 HEAD 且不可复制，长分支名原样透传', () => {
  const detached = { shaText: null, shaTitle: null, branchText: 'HEAD', branchCopyable: false, branchValue: null }
  assert.deepEqual(regionHeadMetaOf({ selectedSha: null, repoBranch: null }), detached)
  assert.deepEqual(regionHeadMetaOf({ selectedSha: null, repoBranch: '' }), detached)
  const longName = 'feature/' + 'x'.repeat(80)
  const meta = regionHeadMetaOf({ selectedSha: null, repoBranch: longName })
  assert.equal(meta.branchText, longName, 'the view layer ellipsizes; the metadata passes it through')
  assert.equal(meta.branchCopyable, true)
  assert.equal(meta.branchValue, longName)
})

test('TC-006-3 异常：repoBranch 为 undefined 或空白字符串按分离 HEAD 处理', () => {
  for (const repoBranch of [undefined, '   ']) {
    assert.deepEqual(regionHeadMetaOf({ selectedSha: null, repoBranch }), {
      shaText: null,
      shaTitle: null,
      branchText: 'HEAD',
      branchCopyable: false,
      branchValue: null
    })
  }
})

test('TC-007-1 正常：选中完整 SHA 时显示前 7 位短 SHA，悬停标题为完整 SHA', () => {
  const meta = regionHeadMetaOf({ selectedSha: SHA, repoBranch: 'main' })
  assert.equal(meta.shaText, SHA.slice(0, 7))
  assert.equal(meta.shaTitle, SHA)
  assert.equal(meta.branchText, 'main')
})

test('TC-007-2 边界：WIP 行显示 WIP，恰好 7 位字符串原样返回', () => {
  const wip = regionHeadMetaOf({ selectedSha: 'WIP', repoBranch: 'main' })
  assert.equal(wip.shaText, 'WIP')
  assert.equal(wip.shaTitle, 'WIP')
  const seven = regionHeadMetaOf({ selectedSha: 'abc1234', repoBranch: 'main' })
  assert.equal(seven.shaText, 'abc1234')
  assert.equal(seven.shaTitle, 'abc1234')
})

test('TC-007-3 异常：未选中或非字符串选中值不显示 SHA 段', () => {
  for (const selectedSha of [null, '', undefined, 123]) {
    const meta = regionHeadMetaOf({ selectedSha, repoBranch: 'main' })
    assert.equal(meta.shaText, null)
    assert.equal(meta.shaTitle, null)
  }
})
