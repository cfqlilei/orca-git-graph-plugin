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
  REFS_AUX_PX,
  refsBadgeBudget,
  scalePx,
  WIDTH_PRESETS
} from '../src/logic/table-metrics.mjs'
import { ellipsizeRef } from '../src/logic/refs-cell.mjs'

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

test('TC-001-2 边界：changes 基准宽 64 与地板 40 容纳纯文件数文本', () => {
  assert.equal(BASE_WIDTHS.changes, 64, '变更列只显示文件数，基准宽随之收窄')
  assert.equal(MIN_WIDTHS.changes, 40)
  assert.ok(BASE_WIDTHS.changes >= 4 * CHAR_PX, '基准宽容纳四位文件数（如 1234）')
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

test('TC-001-3 异常：极窄列（收缩地板 48px）预算 6 字符，不短于省略号最小可读长度', () => {
  assert.equal(badgeCharBudget(MIN_WIDTHS.refs), 6)
  // A 6-char budget = 5 glyphs + ellipsis: still readable and fits the 48px floor
  const clipped = ellipsizeRef('feature/very-long-branch-name', badgeCharBudget(MIN_WIDTHS.refs))
  assert.equal(Array.from(clipped).length, 6)
  assert.ok(clipped.endsWith('…'))
})

// ---- R-104 fix (DP-07 verifier follow-up): message button text budget (no-overflow floor) ----
// DP-08 D-204 (REQ-004): cap lowered 80 → 64 — 64×8=512px keeps the grow-mode button inside the
// narrowest realistic panel far more often than 80×8=640px; full value still reachable via tooltip.

test('TC-004-1 正常：grow 模式消息按钮保守字符上限常量为 64', () => {
  assert.equal(MESSAGE_CHAR_MAX, 64)
})

// ---- Lane-density tiers / refs budget (DP-20261129-09): auxiliary element reservation and the
// clamped refs badge budget (REQ-003 / REQ-004) ----

test('DP-09-1 正常：refs 辅助元素预留宽常量 more28/worktree24/aheadBehind48/gap4', () => {
  assert.deepEqual(REFS_AUX_PX, { more: 28, worktree: 24, aheadBehind: 48, gap: 4 })
})

test('DP-09-2 边界：badgeCharBudget 为单位数预算（8px/单位，与 autofit unitsOf 同口径）', () => {
  assert.equal(badgeCharBudget(200), 25)
  assert.equal(badgeCharBudget(48), 6)
})

test('DP-09-3 异常：refs 预算扣除辅助预留后为负归零，不设保底', () => {
  assert.equal(refsBadgeBudget(150, 0), 18, '无辅助元素时取全额预算')
  assert.equal(refsBadgeBudget(150, 32), 14, '有辅助元素时扣预留')
  assert.equal(refsBadgeBudget(48, 32), 2, '窄列扣预留后仅余 2 单位')
  assert.equal(refsBadgeBudget(24, 32), 0, '预留超出列宽时归零（无保底，保底会破坏零越界）')
  assert.equal(refsBadgeBudget(0, 0), 0)
})
