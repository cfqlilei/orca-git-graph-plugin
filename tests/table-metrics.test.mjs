// TC-002 (REQ-002): datetime format carries the year; TC-004 (REQ-004/005): the per-column
// minimum-width system with preset scaling. Pure unit targets in src/logic/table-metrics.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  badgeCharBudget,
  BASE_WIDTHS,
  CHAR_PX,
  COL_IDS,
  formatDatetime,
  HANDLE_SLOT_PX,
  MESSAGE_CHAR_MAX,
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

test('TC-004-2 边界：收缩触底时取列独立收缩地板而非全局 48', () => {
  // refs 150 × 0.3 = 45 → floored at its shrink floor 48
  assert.equal(scalePx(BASE_WIDTHS.refs, 0.3, MIN_WIDTHS.refs), 48)
  // datetime 118 × 0.7 = 83 → floored at 88
  assert.equal(scalePx(BASE_WIDTHS.datetime, 0.7, MIN_WIDTHS.datetime), 88)
  // compact preset stays above every floor: 118×0.85=100, 72×0.85=61, 150×0.85=128
  assert.equal(scalePx(BASE_WIDTHS.datetime, WIDTH_PRESETS.compact, MIN_WIDTHS.datetime), 100)
  assert.equal(scalePx(BASE_WIDTHS.sha, WIDTH_PRESETS.compact, MIN_WIDTHS.sha), 61)
  assert.equal(scalePx(BASE_WIDTHS.refs, WIDTH_PRESETS.compact, MIN_WIDTHS.refs), 128)
})

// ---- UI layout revamp 2 (P1): shrink floors replace the content lower bounds (REQ-001) ----

test('TC-001-2 边界：新收缩地板常量 refs48/message72/author40/datetime88/sha48/changes40', () => {
  assert.deepEqual(MIN_WIDTHS, { refs: 48, message: 72, author: 40, datetime: 88, sha: 48, changes: 40 })
})

test('TC-001-1 正常：scalePx 四舍五入且收缩后不低于新地板', () => {
  for (const scale of [0.85, 1, 1.25]) {
    assert.equal(
      scalePx(BASE_WIDTHS.changes, scale, MIN_WIDTHS.changes),
      Math.max(MIN_WIDTHS.changes, Math.round(BASE_WIDTHS.changes * scale))
    )
    assert.equal(
      scalePx(BASE_WIDTHS.author, scale, MIN_WIDTHS.author),
      Math.max(MIN_WIDTHS.author, Math.round(BASE_WIDTHS.author * scale))
    )
  }
})

test('TC-001-3 异常：预置档之外的极端 scale 也被地板 clamp', () => {
  assert.equal(scalePx(BASE_WIDTHS.changes, 0.1, MIN_WIDTHS.changes), 40)
  assert.equal(scalePx(BASE_WIDTHS.author, 0.2, MIN_WIDTHS.author), 40)
  assert.equal(scalePx(BASE_WIDTHS.sha, 0.5, MIN_WIDTHS.sha), 48)
})

test('TC-001-2 边界：changes 基准宽 120 容纳文件数与增删行数，地板 40', () => {
  assert.equal(BASE_WIDTHS.changes, 120, '基准宽保留行统计空间')
  assert.equal(MIN_WIDTHS.changes, 40)
  assert.ok(BASE_WIDTHS.changes >= '1234 +1234 -123'.length * CHAR_PX, '基准宽容纳文件数和行数')
  assert.ok(MIN_WIDTHS.changes >= 3 * CHAR_PX, '地板容纳三位文件数 + 省略空间')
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

// ---- Table redesign (DP-20261129-06 P1): the 20px handle slot becomes a first-class grid cell ----

test('TC-001-1 正常：柄槽常量 HANDLE_SLOT_PX 为 20（Button xs h-6 px-2 自然宽取整）', () => {
  assert.equal(HANDLE_SLOT_PX, 20)
})

// ---- Acceptance fixes (DP-20261129-07 P1): width-aware badge char budget (REQ-001) ----
// DP-08 D-202: CHAR_PX corrected 7 → 8 (conservative upper bound of the 12px Geist digit/letter
// width) so autofit widths never undershoot the real fixed-column text width (REQ-003).

test('TC-001-1 正常：CHAR_PX=8 且 refs 基准宽 150 换算字符预算 18（大于固定 16）', () => {
  assert.equal(CHAR_PX, 8)
  assert.equal(badgeCharBudget(BASE_WIDTHS.refs), 18)
})

test('TC-001-2 边界：autofit 加宽 refs 列后预算随之增大（219px → 27 字符）', () => {
  assert.equal(badgeCharBudget(219), 27)
})

test('TC-001-3 异常：极窄列（收缩地板 48px）预算 6 单位，不短于省略号最小可读长度', () => {
  assert.equal(badgeCharBudget(MIN_WIDTHS.refs), 6)
})

// ---- R-104 fix (DP-07 verifier follow-up): message button text budget (no-overflow floor) ----
// DP-08 D-204 (REQ-004): cap lowered 80 → 64 — 64×8=512px keeps the grow-mode button inside the
// narrowest realistic panel far more often than 80×8=640px; full value still reachable via tooltip.

test('TC-004-1 正常：grow 模式消息按钮保守字符上限常量为 64', () => {
  assert.equal(MESSAGE_CHAR_MAX, 64)
})

// ---- Lane-density tiers (DP-20261129-09): the badge budget in width units is shared with the
// autofit scale (the refs cell itself now truncates via CSS only) ----

test('DP-09-2 边界：badgeCharBudget 为单位数预算（8px/单位，与 autofit unitsOf 同口径）', () => {
  assert.equal(badgeCharBudget(200), 25)
  assert.equal(badgeCharBudget(48), 6)
})

test('TC-008 窄面板优先保留分支、图、提交和文件数，恢复宽度不改变用户设置', async () => {
  const { fitTableWidths } = await import('../src/logic/table-metrics.mjs')
  const widths = Object.freeze({ refs: 150, graph: 62, message: null, author: 96, datetime: 118, sha: 72, changes: 120 })
  assert.deepEqual(fitTableWidths(960, widths), widths)
  const narrow = fitTableWidths(360, widths)
  assert.deepEqual(Object.keys(narrow).sort(), ['changes', 'graph', 'message', 'refs'])
  assert.equal(narrow.message, null)
  assert.equal(narrow.changes, 40)
  const { changes, ...hidden } = widths
  assert.equal('changes' in fitTableWidths(360, hidden), false)
  assert.equal('changes' in fitTableWidths(960, hidden), false)
  for (const input of [widths, hidden, { ...widths, refs: 500, graph: 430, message: 560 }]) {
    const fitted = fitTableWidths(360, input)
    const values = Object.values(fitted)
    const occupied = values.reduce((sum, width) => sum + (width ?? 72), 0) + 6 * (values.length - 1)
    assert.ok(occupied <= 360, JSON.stringify(fitted))
    assert.ok(fitted.refs >= 48 && fitted.graph >= 24)
    assert.ok(fitted.message === null || fitted.message >= 72)
  }
  assert.deepEqual(fitTableWidths(960, widths), widths)
})
