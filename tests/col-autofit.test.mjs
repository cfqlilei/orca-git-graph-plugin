// TC-005 (revamp, REQ-006): double-press column autofit state machine — pure functions in
// src/logic/col-autofit.mjs (pairing window, same-column matching, content width with cap).
// TC-003 (DP-08 REQ-003): the estimate is single-sourced on CHAR_PX (D-202) and fixed-length
// columns never undershoot their real text width after autofit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AUTOFIT_MAX_PX, autofitWidth, DOUBLE_PRESS_MS, isDoubleClick, leftColumnOf, MAX_COL_PX, RESIZE_KEY_STEP_PX, resizeWidth } from '../src/logic/col-autofit.mjs'
import { badgeCharBudget, CHAR_PX, REFS_ICON_GAP_PX, REFS_ICON_PX } from '../src/logic/table-metrics.mjs'

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')

test('TC-005-1 正常：同列两次按压间隔 300ms 判定双击', () => {
  assert.equal(isDoubleClick({ colId: 'author', time: 1000 }, 1300, 'author'), true)
  assert.equal(isDoubleClick({ colId: 'author', time: 1000 }, 1000, 'author'), true)
  // First press ever: no previous record
  assert.equal(isDoubleClick(null, 500, 'author'), false)
})

test('TC-005-2 边界：间隔 500ms 不判双击；跨列不判双击', () => {
  assert.equal(isDoubleClick({ colId: 'author', time: 1000 }, 1500, 'author'), false)
  assert.equal(isDoubleClick({ colId: 'author', time: 1000 }, 1000 + DOUBLE_PRESS_MS, 'author'), false)
  // Inside the window but a different handle
  assert.equal(isDoubleClick({ colId: 'author', time: 1000 }, 1200, 'sha'), false)
})

test('TC-005-1 正常：内容驱动宽度 = 最长内容 + padding，封顶 420', () => {
  const rows = [
    { message: 'feat: add b' },
    { message: 'refactor: rewrite the whole lane renderer with solid segments' },
    { message: 'fix: x' }
  ]
  // Longest content (61 chars) exceeds the cap → capped
  assert.equal(autofitWidth(rows, 'message'), AUTOFIT_MAX_PX)
  // Short content measures exactly: 'feat: add b' = 11 units → 11 × CHAR_PX + 16
  assert.equal(autofitWidth([{ message: 'feat: add b' }], 'message'), 11 * CHAR_PX + 16)
  // CJK characters count double units
  assert.equal(autofitWidth([{ author: '主干部署' }], 'author'), 8 * CHAR_PX + 16)
  // Very long content hits the cap
  assert.equal(autofitWidth([{ message: 'x'.repeat(200) }], 'message'), AUTOFIT_MAX_PX)
})

test('TC-005-3 异常：空数据页自适应宽度回退默认（返回 0）', () => {
  assert.equal(autofitWidth([], 'message'), 0)
  assert.equal(autofitWidth([{ author: '' }, { author: '' }], 'author'), 0)
})

// ---- DP-08 (REQ-003): estimate single-sourcing and fixed-length column safety ----

test('TC-003-1 正常：估宽引用 CHAR_PX 单源（col-autofit 无硬编码字宽常量）', async () => {
  const source = await readFile(join(srcRoot, 'logic', 'col-autofit.mjs'), 'utf8')
  assert.ok(
    source.includes('CHAR_PX'),
    'col-autofit.mjs 应引用 table-metrics 的 CHAR_PX（单源）'
  )
  assert.ok(
    !/\*\s*7\b/.test(source),
    'col-autofit.mjs 不应再硬编码 7px/字符字宽（D-202 双常量缺陷）'
  )
})

test('TC-003-2 边界：datetime 16 字符 autofit 宽度 ≥ 真实文本宽（不触发截断）', () => {
  const width = autofitWidth([{ datetime: '2026/11/29 16:37' }], 'datetime')
  assert.equal(width, 16 * CHAR_PX + 16)
  // 12px Geist digit/slash real width upper bound ≈ 7.5px/char → 16×7.5 = 120
  assert.ok(width >= 16 * 7.5 + 16, 'autofit 宽度应不低于 16 字符真实文本宽（REQ-003 不裁剪）')
})

test('TC-003-3 异常：sha 与徽章预算随 CHAR_PX 常量联动（常量改值预算随动）', () => {
  // sha 7 chars derives from the same constant chain
  assert.equal(autofitWidth([{ sha: '784361f' }], 'sha'), 7 * CHAR_PX + 16)
  // badge budget re-derives from CHAR_PX (a constant bump moves the truncation point)
  assert.equal(badgeCharBudget(150), Math.floor(150 / CHAR_PX))
})

// ---- DP-20261130-02 (REQ-006): drag width clamp and keyboard step ----

test('TC-008-1 正常：起始 150 + 位移 30 → 180，位移 0 保持原宽', () => {
  assert.equal(resizeWidth(150, 30, 48), 180)
  assert.equal(resizeWidth(150, 0, 48), 150)
})

test('TC-008-2 边界：低于地板取地板，超过 640 取上限，小数四舍五入', () => {
  assert.equal(resizeWidth(60, -40, 48), 48, '低于列地板时夹到地板')
  assert.equal(resizeWidth(600, 100, 48), MAX_COL_PX, '超过上限时夹到 640')
  assert.equal(MAX_COL_PX, 640)
  assert.equal(RESIZE_KEY_STEP_PX, 8)
  assert.equal(resizeWidth(150.4, 0.3, 48), 151, 'round(150.7)')
})

test('TC-003 图形列拖动与键盘步进受动态上限约束，普通列保持 640px 上限', () => {
  assert.equal(resizeWidth(132, 11, 44, 132), 132)
  assert.equal(resizeWidth(132, 11, 44, 143), 143)
  assert.equal(resizeWidth(44, -11, 44, 143), 44)
  assert.equal(resizeWidth(638, 11, 44, 891), 649)
  assert.equal(resizeWidth(638, 400, 44, 891), 891)
  assert.equal(resizeWidth(638, 11, 48), 640)
})

test('TC-008-3 异常：非有限位移按 0 处理，不产生 NaN 宽度', () => {
  assert.equal(resizeWidth(150, NaN, 48), 150)
  assert.equal(resizeWidth(150, Infinity, 48), 150)
  assert.equal(resizeWidth(150, -Infinity, 48), 150)
  assert.equal(resizeWidth(150, undefined, 48), 150)
})

// ---- DP-20261130-03 (REQ-002): a handle double press fits the column to its left ----

const COLS = ['refs', 'graph', 'message', 'author', 'datetime', 'sha', 'changes']

test('TC-002-1 正常：手柄的左列换算返回相邻左列（含 graph 列）', () => {
  assert.equal(leftColumnOf(COLS, 'graph'), 'refs')
  assert.equal(leftColumnOf(COLS, 'message'), 'graph', 'message 手柄双击作用于 graph 列')
  assert.equal(leftColumnOf(COLS, 'changes'), 'sha')
})

test('TC-002-2 边界：隐藏变更列后柄列减少，换算仍取可见序列的左邻', () => {
  const visible = COLS.filter((colId) => colId !== 'changes')
  assert.equal(leftColumnOf(visible, 'sha'), 'datetime')
  assert.equal(leftColumnOf(visible, 'changes'), null, '不可见列没有手柄')
})

test('TC-002-3 异常：第一列手柄无左列返回 null；未知列返回 null', () => {
  assert.equal(leftColumnOf(COLS, 'refs'), null)
  assert.equal(leftColumnOf(COLS, 'nope'), null)
  assert.equal(leftColumnOf([], 'refs'), null)
})

// ---- DP-20261201-05 (REQ-009): the refs fit budgets the status icons the cell renders ----

test('TC-004-1 正常：三枚图标宽度计入 refs 自适应（3×12 + 2×3）', () => {
  const iconPx = 3 * REFS_ICON_PX + 2 * REFS_ICON_GAP_PX
  assert.equal(REFS_ICON_PX, 12)
  assert.equal(REFS_ICON_GAP_PX, 3)
  assert.equal(autofitWidth([{ refs: 'main' }], 'refs', iconPx), 4 * CHAR_PX + 16 + iconPx)
})

test('TC-004-2 边界：不传 extraPx 时宽度与既有口径逐字节一致', () => {
  assert.equal(autofitWidth([{ refs: 'main' }], 'refs'), 4 * CHAR_PX + 16)
  assert.equal(autofitWidth([{ message: 'feat: add b' }], 'message'), 11 * CHAR_PX + 16)
})

test('TC-004-3 异常：文本很长时仍封顶 AUTOFIT_MAX_PX', () => {
  assert.equal(autofitWidth([{ refs: 'x'.repeat(200) }], 'refs', 3 * REFS_ICON_PX + 2 * REFS_ICON_GAP_PX), AUTOFIT_MAX_PX)
})

test('重排并隐藏相邻列后，双击手柄使用当前可见顺序', () => {
  const visible = ['refs', 'graph', 'datetime', 'message', 'sha']
  assert.equal(leftColumnOf(visible, 'message'), 'datetime')
  assert.equal(leftColumnOf(visible, 'sha'), 'message')
  assert.equal(leftColumnOf(visible, 'author'), null)
})
