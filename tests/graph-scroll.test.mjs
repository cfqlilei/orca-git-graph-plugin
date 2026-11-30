// TC-002 / TC-003 graph column horizontal scroll geometry (graph-column narrow scroll plan
// §6.2.3): offset, thumb size/position and the drag/wheel mappings are pure functions so the
// view stays a thin renderer over one scroll state.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  GRAPH_THUMB_MIN_PX,
  graphOffsetOf,
  graphScrollFromThumbDrag,
  graphScrollFromWheel,
  graphScrollMax,
  graphThumbLeft,
  graphThumbWidth
} from '../src/logic/graph-scroll.mjs'

test('TC-002-1 正常：内容容得下列宽时无横向滚动、图形居中', () => {
  assert.equal(graphScrollMax(63, 300), 0, '内容窄于列宽时滚动上限为 0')
  assert.equal(graphOffsetOf(63, 300, 0), 118.5, '居中量 (300 − 63) / 2')
})

test('TC-002-2 边界：内容超宽时偏移随滚动左移并在上限夹紧', () => {
  assert.equal(graphScrollMax(300, 60), 240)
  assert.equal(graphOffsetOf(300, 60, 0), 0, '滚动 0 时左端对齐')
  assert.equal(graphOffsetOf(300, 60, 240), -240)
  assert.equal(graphOffsetOf(300, 60, 999), -240, '滚动超程按上限夹紧')
  assert.equal(graphOffsetOf(300, 60, -10), 0, '负滚动按 0 夹紧')
})

test('TC-002-3 异常：内容变窄后旧滚动值按新上限夹紧，偏移不越界', () => {
  assert.equal(graphScrollMax(200, 60), 140)
  assert.equal(graphOffsetOf(200, 60, 240), -140)
})

test('TC-003-1 正常：滑块按内容/列宽比例收缩，位置随滚动线性推进', () => {
  assert.equal(GRAPH_THUMB_MIN_PX, 16)
  assert.equal(graphThumbWidth(200, 300, 150), 100, '轨道 200 × 150 / 300')
  assert.equal(graphThumbWidth(200, 63, 300), 0, '无溢出时不渲染滑块')
  assert.equal(graphThumbLeft(200, 100, 0, 150), 0)
  assert.equal(graphThumbLeft(200, 100, 75, 150), 50)
  assert.equal(graphThumbLeft(200, 100, 150, 150), 100)
  assert.equal(graphThumbLeft(200, 100, 0, 0), 0, '行程为 0 时位置为 0')
})

test('TC-003-2 边界：最小滑块在窄轨道上拖动 8px 走完全程，超程夹紧', () => {
  assert.equal(graphThumbWidth(24, 300, 24), 16)
  assert.equal(graphScrollFromThumbDrag(0, 8, 24, 16, 24), 24, '行程 8px 的 8px 拖动到上限')
  assert.equal(graphScrollFromThumbDrag(0, 100, 24, 16, 24), 24)
  assert.equal(graphScrollFromThumbDrag(10, -100, 24, 16, 24), 0)
})

test('TC-003-3 异常：行程为 0 或 delta 非有限值时不产生滚动', () => {
  assert.equal(graphScrollFromThumbDrag(0, 10, 16, 16, 40), 0, '轨道宽等于滑块宽时拖动无效')
  assert.equal(graphScrollFromThumbDrag(12, 10, 200, 100, 0), 0, '上限为 0 时起始值夹紧为 0')
  assert.equal(graphScrollFromWheel(20, 30, 40), 40, '20 + 30 超上限夹紧')
  assert.equal(graphScrollFromWheel(20, -30, 40), 0, '负向超程夹紧为 0')
  assert.equal(graphScrollFromWheel(20, NaN, 40), 20)
  assert.equal(graphScrollFromWheel(20, Infinity, 40), 20)
})
