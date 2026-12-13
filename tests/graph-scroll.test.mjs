// TC-002 / TC-003 graph column horizontal scroll geometry (graph-column narrow scroll plan
// §6.2.3): offset, thumb size/position and the drag/wheel mappings are pure functions so the
// view stays a thin renderer over one scroll state. TC-004 / TC-005 / TC-006 add the auto-follow
// geometry (DP-20261201-10): node visibility, centered target and the ease-out curve. TC-301 adds
// the anchor line of the follow row (DP-20261206-02): a quarter down the viewport, not its top edge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  GRAPH_ANCHOR_RATIO,
  GRAPH_FOLLOW_MS,
  GRAPH_THUMB_MIN_PX,
  graphAnchorLine,
  graphEaseOut,
  graphFollowTarget,
  graphNodeVisible,
  graphOffsetOf,
  graphScrollFromThumbDrag,
  graphScrollFromWheel,
  graphScrollMax,
  graphThumbLeft,
  graphThumbWidth
} from '../src/logic/graph-scroll.mjs'

test('TC-002-1 正常：内容容得下列宽时无横向滚动、图形靠左', () => {
  assert.equal(graphOffsetOf(22, 300, 120), 0)
  assert.equal(graphScrollMax(63, 300), 0, '内容窄于列宽时滚动上限为 0')
  assert.equal(graphOffsetOf(63, 300, 0), 0, '第一轨固定靠左')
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

test('TC-004-1 正常：圆点完整落在列宽内时判定为可见', () => {
  assert.equal(GRAPH_FOLLOW_MS, 200, '跟随时长常量')
  assert.equal(graphNodeVisible(5.5, 0, 24, 3.5), true, '首道圆点贴左但完整可见')
  assert.equal(graphNodeVisible(16.5, 0, 24, 3.5), true, '中部圆点完整可见')
})

test('TC-004-2 边界：圆点恰好贴住左右边缘判为可见，超出 1px 判为不可见', () => {
  assert.equal(graphNodeVisible(3.5, 0, 24, 3.5), true, 'x − r = 0 贴左边缘')
  assert.equal(graphNodeVisible(20.5, 0, 24, 3.5), true, 'x + r = 列宽贴右边缘')
  assert.equal(graphNodeVisible(2.5, 0, 24, 3.5), false, '左边缘超出 1px')
  assert.equal(graphNodeVisible(21.5, 0, 24, 3.5), false, '右边缘超出 1px')
})

test('TC-004-3 异常：滚动值大于圆点横坐标时圆点被裁到左侧，判为不可见', () => {
  assert.equal(graphNodeVisible(5.5, 20, 24, 3.5), false, '屏幕横坐标 x = 5.5 − 20')
  assert.equal(graphNodeVisible(38.5, 0, 24, 3.5), false, '圆点在列右侧之外')
})

test('TC-005-1 正常：目标把圆点中心对到列中心', () => {
  assert.equal(graphFollowTarget(38.5, 24, 100), 26.5, '38.5 − 24 / 2')
})

test('TC-005-2 边界：目标夹紧在 [0, max] 内', () => {
  assert.equal(graphFollowTarget(5.5, 24, 100), 0, '居中量为负时夹紧为 0')
  assert.equal(graphFollowTarget(200, 24, 100), 100, '居中量超过上限时夹紧为 max')
})

test('TC-005-3 异常：上限为 0 或圆点坐标非有限值时返回 0', () => {
  assert.equal(graphFollowTarget(38.5, 24, 0), 0)
  assert.equal(graphFollowTarget(NaN, 24, 100), 0)
  assert.equal(graphFollowTarget(Infinity, 24, 100), 0)
  assert.equal(graphFollowTarget(-Infinity, 24, 100), 0)
})

test('TC-006-1 正常：缓出曲线 0→0、1→1、0.5→0.875', () => {
  assert.equal(graphEaseOut(0), 0)
  assert.equal(graphEaseOut(1), 1)
  assert.equal(graphEaseOut(0.5), 0.875, '1 − (1 − 0.5)³')
})

test('TC-006-2 边界：负进度与大于 1 的进度夹紧到 0 与 1', () => {
  assert.equal(graphEaseOut(-0.5), 0)
  assert.equal(graphEaseOut(1.5), 1)
})

test('TC-006-3 异常：非有限进度给出确定的夹紧值', () => {
  assert.equal(graphEaseOut(NaN), 0, 'NaN 按 0 处理')
  assert.equal(graphEaseOut(Infinity), 1, '正无穷夹紧为 1')
  assert.equal(graphEaseOut(-Infinity), 0, '负无穷夹紧为 0')
})

test('TC-301-1 正常：锚点线在容器顶部下方四分之一可见高度处', () => {
  assert.equal(GRAPH_ANCHOR_RATIO, 0.25, '跟随锚点比例常量')
  assert.equal(graphAnchorLine(100, 400), 200, '100 + 400 × 0.25')
})

test('TC-301-2 边界：高度为 0 时锚点线落在顶边，负高度按顶边夹紧', () => {
  assert.equal(graphAnchorLine(0, 0), 0)
  assert.equal(graphAnchorLine(50, -20), 50, '负高度按 0 处理')
})

test('TC-301-3 异常：高度非有限值时锚点线落在顶边', () => {
  assert.equal(graphAnchorLine(120, NaN), 120)
  assert.equal(graphAnchorLine(120, Infinity), 120)
  assert.equal(graphAnchorLine(120, -Infinity), 120)
})
