// TC-002 (REQ-002): datetime format carries the year; TC-004 (REQ-004/005): the per-column
// minimum-width system with preset scaling. Pure unit targets in src/logic/table-metrics.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BASE_WIDTHS,
  COL_IDS,
  formatDatetime,
  MIN_COL_PX,
  MIN_WIDTHS,
  scalePx,
  WIDTH_PRESETS
} from '../src/logic/table-metrics.mjs'

test('TC-002-1 正常：严格 ISO 时间输出 yyyy/mm/dd hh:mm 带年份', () => {
  assert.equal(formatDatetime('2026-11-29T03:12:00+08:00'), '2026/11/29 03:12')
  assert.equal(formatDatetime('2026-11-01T10:00:00Z'), '2026/11/01 10:00')
})

test('TC-002-2 边界：月初零值保留补零', () => {
  assert.equal(formatDatetime('2026-01-01T00:00:00+08:00'), '2026/01/01 00:00')
})

test('TC-002-3 异常：非 ISO 输入原样返回', () => {
  assert.equal(formatDatetime('not-a-date'), 'not-a-date')
  assert.equal(formatDatetime(''), '')
})

test('TC-004-1 正常：各列基准宽 × 三档预置输出符合独立最小宽', () => {
  for (const scale of Object.values(WIDTH_PRESETS)) {
    assert.equal(scalePx(BASE_WIDTHS.datetime, scale, MIN_WIDTHS.datetime), Math.max(MIN_WIDTHS.datetime, Math.round(BASE_WIDTHS.datetime * scale)))
    assert.equal(scalePx(BASE_WIDTHS.refs, scale, MIN_WIDTHS.refs), Math.max(MIN_WIDTHS.refs, Math.round(BASE_WIDTHS.refs * scale)))
    assert.equal(scalePx(BASE_WIDTHS.sha, scale, MIN_WIDTHS.sha), Math.max(MIN_WIDTHS.sha, Math.round(BASE_WIDTHS.sha * scale)))
  }
  // normal preset keeps the base widths
  assert.equal(scalePx(BASE_WIDTHS.datetime, 1, MIN_WIDTHS.datetime), 118)
  assert.equal(scalePx(BASE_WIDTHS.refs, 1, MIN_WIDTHS.refs), 150)
})

test('TC-004-2 边界：compact 档触底时取列独立最小宽而非全局 48', () => {
  // datetime 118 × 0.85 = 100 → floored at its dedicated 110 (not the global 48)
  assert.equal(scalePx(BASE_WIDTHS.datetime, WIDTH_PRESETS.compact, MIN_WIDTHS.datetime), 110)
  // sha 72 × 0.85 = 61 → floored at 64
  assert.equal(scalePx(BASE_WIDTHS.sha, WIDTH_PRESETS.compact, MIN_WIDTHS.sha), 64)
  // refs 150 × 0.85 = 128 stays above its floor 64
  assert.equal(scalePx(BASE_WIDTHS.refs, WIDTH_PRESETS.compact, MIN_WIDTHS.refs), 128)
})

test('TC-004-3 异常：未提供列最小宽时回退全局最小', () => {
  assert.equal(scalePx(20, 1), MIN_COL_PX)
  assert.equal(scalePx(100, 1), 100)
  assert.equal(scalePx(100, 0.1), MIN_COL_PX)
})

test('TC-004 附带：最小宽映射与基准宽覆盖全部列 id（message 仅最小宽无基准）', () => {
  assert.deepEqual([...COL_IDS].sort(), ['author', 'changes', 'datetime', 'message', 'refs', 'sha'])
  for (const id of COL_IDS) {
    assert.equal(typeof MIN_WIDTHS[id], 'number', `MIN_WIDTHS.${id} 应存在`)
  }
  assert.equal(BASE_WIDTHS.message, undefined, 'message 列无基准宽（弹性占满剩余宽）')
})
