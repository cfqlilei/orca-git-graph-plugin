// TC-001 (DP-20261209-02): region-split pure functions — the lower region's share of the two
// stacked regions, the drag conversion with both region floors, the arrow-key step and the
// invalid-value fallbacks. The split gesture itself is exercised by the visual smoke (TC-005).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_LOWER_SHARE,
  KEY_STEP_PX,
  MAX_SHARE,
  MIN_REGION_PX,
  MIN_SHARE,
  clampShare,
  shareAfterStep,
  shareFromDrag
} from '../src/logic/region-split.mjs'

test('TC-001-1 正常：拖动换算按指针位移改变下区比例', () => {
  // 600 upper + 200 lower = 800; the splitter follows the pointer, so dragging 100px down
  // shrinks the lower region to 100. Dragging up grows it: 50px up -> 250, 100px up -> 300.
  const share = shareFromDrag({ startLowerPx: 200, startUpperPx: 600, deltaY: 100 })
  assert.equal(share, 100 / 800)
  assert.equal(shareFromDrag({ startLowerPx: 200, startUpperPx: 600, deltaY: -50 }), 250 / 800)
  assert.equal(shareFromDrag({ startLowerPx: 200, startUpperPx: 600, deltaY: -100 }), 300 / 800)
  assert.equal(shareFromDrag({ startLowerPx: 200, startUpperPx: 600, deltaY: 0 }), DEFAULT_LOWER_SHARE)
})

test('TC-001-2 边界：上下限钳制与极短面板取中间比例', () => {
  const total = 800
  // Dragging far past the bottom stops at MIN_REGION_PX: 200 - 10000 clamps to 96.
  const down = shareFromDrag({ startLowerPx: 200, startUpperPx: 600, deltaY: 10000 })
  assert.equal(down, MIN_REGION_PX / total)
  assert.ok(down <= MAX_SHARE && down >= MIN_SHARE)
  // Dragging far past the top stops at total - MIN_REGION_PX: 200 + 10000 clamps to 704.
  const up = shareFromDrag({ startLowerPx: 200, startUpperPx: 600, deltaY: -10000 })
  assert.equal(up, (total - MIN_REGION_PX) / total)
  // A panel shorter than two floors cannot satisfy both: fixed middle share.
  assert.equal(shareFromDrag({ startLowerPx: 80, startUpperPx: 80, deltaY: 200 }), 0.5)
  assert.equal(shareFromDrag({ startLowerPx: 0, startUpperPx: 0, deltaY: 10 }), DEFAULT_LOWER_SHARE)
})

test('TC-001-3 异常：非有限数回退默认，越界值钳到边界', () => {
  assert.equal(clampShare(Number.NaN), DEFAULT_LOWER_SHARE)
  assert.equal(clampShare(Number.POSITIVE_INFINITY), DEFAULT_LOWER_SHARE)
  assert.equal(clampShare(0.95), MAX_SHARE)
  assert.equal(clampShare(-1), MIN_SHARE)
  assert.equal(clampShare(0.4), 0.4)
  // NaN geometry must not leak NaN into the share (the caller would write it to storage).
  assert.equal(shareFromDrag({ startLowerPx: Number.NaN, startUpperPx: 600, deltaY: 10 }), DEFAULT_LOWER_SHARE)
  assert.equal(shareAfterStep({ share: Number.NaN, direction: 1, totalPx: 800 }), DEFAULT_LOWER_SHARE)
})

test('TC-001 附：方向键按固定像素步长换算比例并钳制', () => {
  // 16px of an 800px stack is a 0.02 share step.
  assert.equal(shareAfterStep({ share: 0.25, direction: 1, totalPx: 800 }), 0.27)
  assert.equal(shareAfterStep({ share: 0.25, direction: -1, totalPx: 800 }), 0.23)
  assert.equal(KEY_STEP_PX, 16)
  // No measured height: the share stays where it was (clamped).
  assert.equal(shareAfterStep({ share: 0.4, direction: 1, totalPx: 0 }), 0.4)
  // Stepping past a boundary clamps instead of overflowing.
  assert.equal(shareAfterStep({ share: 0.89, direction: 1, totalPx: 800 }), MAX_SHARE)
  assert.equal(shareAfterStep({ share: 0.11, direction: -1, totalPx: 800 }), MIN_SHARE)
})
