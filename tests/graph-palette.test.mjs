// TC-011 theme palette contract (REQ-004 / REQ-012): the panel ships its own five-color lane
// palette because frames only receive the --orca-* variables (F-005). Both schemes must stay
// index-compatible so a colorIndex means the same lane in light and dark.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LANE_PALETTE, LANE_PALETTE_SIZE, laneColorOf, paletteFor } from '../src/graph/palette.mjs'

/** Module namespace, read dynamically so a deleted export is observable (TC-003-3). */
const paletteModule = await import('../src/graph/palette.mjs')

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

test('TC-011-2 边界：明暗两套长度一致，索引语义一一对应且互不相同', () => {
  assert.equal(LANE_PALETTE.light.length, LANE_PALETTE.dark.length)
  for (let i = 0; i < LANE_PALETTE_SIZE; i++) {
    assert.notEqual(LANE_PALETTE.light[i], LANE_PALETTE.dark[i], `索引 ${i} 明暗应为不同色值`)
    assert.equal(new Set(LANE_PALETTE.light).size, LANE_PALETTE_SIZE, '浅色色板内不得重复')
    assert.equal(new Set(LANE_PALETTE.dark).size, LANE_PALETTE_SIZE, '深色色板内不得重复')
  }
})

test('TC-011-3 异常：colorIndex 取 5/6 取模回到 0/1', () => {
  const palette = paletteFor('dark')
  assert.equal(laneColorOf(palette, 5), laneColorOf(palette, 0))
  assert.equal(laneColorOf(palette, 6), laneColorOf(palette, 1))
  assert.equal(laneColorOf(palette, 0), LANE_PALETTE.dark[0])
})

test('TC-003-1 正常：paletteFor 只返回当前主题的泳道色，无 wip 字段', () => {
  const light = paletteFor('light')
  assert.deepEqual(light.lane, LANE_PALETTE.light)
  assert.equal('wip' in light, false, 'WIP 红已不再进色板')
  const dark = paletteFor('dark')
  assert.deepEqual(dark.lane, LANE_PALETTE.dark)
  assert.equal('wip' in dark, false, 'WIP 红已不再进色板')
  // Unknown scheme falls back to dark (the host default presentation), never to an empty palette
  const unknown = paletteFor('unknown')
  assert.deepEqual(unknown.lane, LANE_PALETTE.dark)
  assert.equal('wip' in unknown, false, '回退主题同样不得带 wip 键')
})

test('TC-003-3 异常：WIP_NODE_COLOR 常量已从模块删除', () => {
  assert.equal('WIP_NODE_COLOR' in paletteModule, false, 'WIP_NODE_COLOR 导出应已删除')
})
