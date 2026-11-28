// TC-005 (revamp, REQ-006): double-press column autofit state machine — pure functions in
// src/logic/col-autofit.mjs (pairing window, same-column matching, content width with cap).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AUTOFIT_MAX_PX, autofitWidth, DOUBLE_PRESS_MS, isDoubleClick } from '../src/logic/col-autofit.mjs'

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
  // Short content measures exactly: 'feat: add b' = 11 units → 11 × 7 + 16
  assert.equal(autofitWidth([{ message: 'feat: add b' }], 'message'), 11 * 7 + 16)
  // CJK characters count double units
  assert.equal(autofitWidth([{ author: '主干部署' }], 'author'), 8 * 7 + 16)
  // Very long content hits the cap
  assert.equal(autofitWidth([{ message: 'x'.repeat(200) }], 'message'), AUTOFIT_MAX_PX)
})

test('TC-005-3 异常：空数据页自适应宽度回退默认（返回 0）', () => {
  assert.equal(autofitWidth([], 'message'), 0)
  assert.equal(autofitWidth([{ author: '' }, { author: '' }], 'author'), 0)
})
