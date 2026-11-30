// TC-006 changes-cell text (REQ-001): the single formatter shared by the cell render and the
// autofit measurement. Target: src/logic/changes-cell.mjs#changesTextOf
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changesTextOf } from '../src/logic/changes-cell.mjs'

test('TC-006-1 正常：文件数与增删行齐全输出「5 +120 -34」', () => {
  assert.equal(changesTextOf({ files: 5, insertions: 120, deletions: 34 }), '5 +120 -34')
})

test('TC-006-2 边界：仅文件数、增删均为零、仅行统计', () => {
  assert.equal(changesTextOf({ files: 5, insertions: null, deletions: null }), '5', '行统计未知时只显示文件数')
  assert.equal(changesTextOf({ files: 5, insertions: 0, deletions: 0 }), '5', '二进制/空改动只显示文件数')
  assert.equal(changesTextOf({ files: null, insertions: 120, deletions: 34 }), '+120 -34', '无文件数时只显示行统计')
})

test('TC-006-3 异常：三项全空输出空串且 undefined/非数字字段不抛错', () => {
  assert.equal(changesTextOf({ files: null, insertions: null, deletions: null }), '')
  assert.equal(changesTextOf({}), '')
  assert.equal(changesTextOf({ files: undefined, insertions: undefined, deletions: undefined }), '')
  assert.equal(changesTextOf({ files: '5', insertions: '12', deletions: '3' }), '', '字符串计数按缺值处理')
  assert.equal(changesTextOf({ files: 5, insertions: NaN, deletions: 3 }), '5', '非有限行统计按未知处理')
  assert.equal(changesTextOf({ files: 5, insertions: Infinity, deletions: Infinity }), '5')
})
