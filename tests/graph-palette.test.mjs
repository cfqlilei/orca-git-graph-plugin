// TC-011 theme palette contract (REQ-004 / REQ-012): the panel ships its own five-color lane
// palette because frames only receive the --orca-* variables (F-005). Both schemes must stay
// index-compatible so a colorIndex means the same lane in light and dark.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LANE_PALETTE, LANE_PALETTE_SIZE, laneColorOf, paletteFor } from '../src/graph/palette.mjs'

/** Strict #rrggbb literal. */
const HEX = /^#[0-9a-f]{6}$/

test('TC-011-1 正常：明暗两套色板各 5 色且均为合法 #rrggbb', () => {
  assert.equal(LANE_PALETTE_SIZE, 5)
  for (const scheme of ['light', 'dark']) {
    const lanes = LANE_PALETTE[scheme]
    assert.equal(lanes.length, LANE_PALETTE_SIZE, `${scheme} 应有 5 个泳道色`)
    for (const color of lanes) {
      assert.match(color, HEX, `${scheme} 色值应为 #rrggbb：${color}`)
    }
  }
})

test('TC-010 native light and dark graph roles', () => {
  assert.deepEqual(LANE_PALETTE.light, ['#ffb000', '#dc267f', '#994f00', '#40b0a6', '#b66dff'])
  assert.deepEqual(LANE_PALETTE.dark, ['#ffb000', '#dc267f', '#ce9178', '#40b0a6', '#b66dff'])
  assert.equal(laneColorOf(paletteFor('light'), -1), '#007acc')
  assert.equal(laneColorOf(paletteFor('dark'), -1), '#3794ff')
  assert.equal(new Set(LANE_PALETTE.light).size, LANE_PALETTE_SIZE)
  assert.equal(new Set(LANE_PALETTE.dark).size, LANE_PALETTE_SIZE)
})

test('TC-011-3 异常：colorIndex 取 5/6 取模回到 0/1', () => {
  const palette = paletteFor('dark')
  assert.equal(laneColorOf(palette, 5), laneColorOf(palette, 0))
  assert.equal(laneColorOf(palette, 6), laneColorOf(palette, 1))
  assert.equal(laneColorOf(palette, 0), LANE_PALETTE.dark[0])
})

test('TC-003-2 边界：paletteFor 返回 lane，未知主题回退深色', () => {
  for (const [scheme, key] of [
    ['light', 'light'],
    ['dark', 'dark'],
    ['unknown', 'dark']
  ]) {
    const palette = paletteFor(scheme)
    assert.deepEqual(palette.lane, LANE_PALETTE[key])
    assert.equal('wip' in palette, false)
  }
})

test('TC-010 tracked upstream uses the native remote ref color in both themes', () => {
  for (const scheme of ['dark', 'light']) {
    assert.equal(laneColorOf(paletteFor(scheme), -2), '#b66dff')
  }
})
