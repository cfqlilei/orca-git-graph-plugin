// TC-003 changes-cell text (REQ-003): the cell shows only the file count; the full statistics live
// in the tooltip built by changesTitleOf. Target: src/logic/changes-cell.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changesTextOf, changesTitleOf } from '../src/logic/changes-cell.mjs'

/** Localized title words the view layer passes (see i18n filesChangedUnit / changesTitleGap). */
const WORDS = { unit: 'files changed', gap: ', ' }

test('TC-003-1 正常：有统计时只返回文件数，title 含增删行', () => {
  assert.equal(changesTextOf({ files: 5, insertions: 120, deletions: 34 }), '5', '变更列只显示文件数')
  assert.equal(
    changesTitleOf({ files: 5, insertions: 120, deletions: 34 }, WORDS),
    '5 files changed, +120 -34',
    'tooltip 保留完整统计'
  )
})

test('TC-003-2 边界：无文件数返回空串；行统计缺失时 title 只出文件数', () => {
  assert.equal(changesTextOf({ files: 5, insertions: null, deletions: null }), '5')
  assert.equal(changesTextOf({ files: 5, insertions: 0, deletions: 0 }), '5')
  assert.equal(changesTextOf({ files: null, insertions: 120, deletions: 34 }), '', '没有文件数就没有文本')
  assert.equal(changesTextOf({}), '')
  assert.equal(changesTitleOf({ files: 5, insertions: null, deletions: null }, WORDS), '5 files changed')
  assert.equal(changesTitleOf({ files: null, insertions: 120, deletions: 34 }, WORDS), '', '没有文件数就没有 title')
  assert.equal(changesTitleOf({}, WORDS), '')
})

test('TC-003-3 异常：非有限数字按缺值处理，不抛错', () => {
  assert.equal(changesTextOf({ files: '5', insertions: '12', deletions: '3' }), '', '字符串计数按缺值处理')
  assert.equal(changesTextOf({ files: 5, insertions: NaN, deletions: 3 }), '5', '非有限行统计按未知处理')
  assert.equal(changesTextOf({ files: Infinity, insertions: 1, deletions: 1 }), '')
  assert.equal(changesTitleOf({ files: 5, insertions: Infinity, deletions: 3 }, WORDS), '5 files changed')
  assert.equal(changesTitleOf({ files: undefined, insertions: undefined, deletions: undefined }, WORDS), '')
})
