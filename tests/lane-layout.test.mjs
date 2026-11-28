// TC-008：lane 拓扑布局算法（方案 §6.2.3 上区分支图表格与 lane 拓扑）。
// 覆盖：线性 / 分叉+合并 / 章鱼合并（3 父）/ 交叉 / 跨页悬垂 / 孤儿 / WIP 虚拟节点 / 色环取模。
import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutLanes, buildGlyphLines } from '../src/logic/lane-layout.mjs'

/** 提交行极简构造（parents 顺序 = git log %P 顺序，首父为主干）。 */
function c(sha, ...parents) {
  return { sha, parents, refs: [] }
}

test('TC-008-1 线性历史：全部落 lane0，无肘形线', () => {
  const commits = [c('c3', 'c2'), c('c2', 'c1'), c('c1')]
  const { items, laneCount } = layoutLanes(commits)
  assert.equal(laneCount, 1)
  assert.deepEqual(
    items.map((x) => x.laneIndex),
    [0, 0, 0]
  )
  assert.deepEqual(items[0].downEdges, [{ toSha: 'c2', toLane: 0, dangling: false }])
  assert.deepEqual(items[2].downEdges, [])
  const { lines } = buildGlyphLines(commits, { items, laneCount })
  assert.deepEqual(
    lines.map((l) => l.slots.map((s) => (s == null ? null : s.char))),
    [['●'], ['●'], ['●']]
  )
  assert.deepEqual(lines.map((l) => l.kind), ['commit', 'commit', 'commit'])
})

test('TC-008-1 分叉+合并：分叉占新高 lane，合并回收最低空 lane', () => {
  // m(parents a2,b1) a2(parent a1) b1(parent a1) a1 —— git --graph 等价形态
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const { items, laneCount } = layoutLanes(commits)
  assert.equal(laneCount, 2)
  assert.deepEqual(
    items.map((x) => x.laneIndex),
    [0, 0, 1, 0]
  )
  // m 的两下行边：主干 a2 留 lane0，分叉 b1 占新高 lane1
  assert.deepEqual(items[0].downEdges, [
    { toSha: 'a2', toLane: 0, dangling: false },
    { toSha: 'b1', toLane: 1, dangling: false }
  ])
  // b1 合并入 a1 所在 lane0（lane1 随即回收）
  assert.deepEqual(items[2].downEdges, [{ toSha: 'a1', toLane: 0, dangling: false }])
  // a1 的上行边来自 a2(lane0) 与 b1(lane1)
  assert.deepEqual(items[3].upEdges, [
    { fromSha: 'a2', fromLane: 0, dangling: false },
    { fromSha: 'b1', fromLane: 1, dangling: false }
  ])
  const { lines } = buildGlyphLines(commits, { items, laneCount })
  assert.deepEqual(
    lines.map((l) => l.slots.map((s) => (s == null ? null : s.char))),
    [
      ['●', null],
      ['├', '╮'],
      ['●', '│'],
      ['│', '●'],
      ['├', '╯'],
      ['●', null]
    ]
  )
})

test('TC-008-2 章鱼合并（3 父）：两个分叉父各占新高 lane', () => {
  const commits = [c('o', 'p1', 'p2', 'p3'), c('p1', 'base'), c('p2', 'base'), c('p3', 'base'), c('base')]
  const { items, laneCount } = layoutLanes(commits)
  assert.equal(laneCount, 3)
  assert.deepEqual(
    items.map((x) => x.laneIndex),
    [0, 0, 1, 2, 0]
  )
  assert.deepEqual(items[0].downEdges, [
    { toSha: 'p1', toLane: 0, dangling: false },
    { toSha: 'p2', toLane: 1, dangling: false },
    { toSha: 'p3', toLane: 2, dangling: false }
  ])
  const { lines } = buildGlyphLines(commits, { items, laneCount })
  assert.deepEqual(
    lines.map((l) => l.slots.map((s) => (s == null ? null : s.char))),
    [
      ['●', null, null],
      ['├', '┬', '╮'],
      ['●', '│', '│'],
      ['│', '●', '│'],
      ['├', '╯', '│'],
      ['│', null, '●'],
      ['├', '─', '╯'],
      ['●', null, null]
    ]
  )
})

test('TC-008-1 交叉：并行支在汇聚点上方交叉穿行', () => {
  // h(p f,g) g(p e1) f(p d1) e1(p c1) d1(p c1) c1 —— 两支互穿后汇聚
  const commits = [c('h', 'f', 'g'), c('g', 'e1'), c('f', 'd1'), c('e1', 'c1'), c('d1', 'c1'), c('c1')]
  const { items, laneCount } = layoutLanes(commits)
  assert.deepEqual(
    items.map((x) => x.laneIndex),
    [0, 1, 0, 1, 0, 1]
  )
  const { lines } = buildGlyphLines(commits, { items, laneCount })
  assert.deepEqual(
    lines.map((l) => l.slots.map((s) => (s == null ? null : s.char))),
    [
      ['●', null],
      ['├', '╮'],
      ['│', '●'],
      ['●', '│'],
      ['│', '●'],
      ['●', '│'],
      ['╰', '┤'],
      [null, '●']
    ]
  )
})

test('TC-008-2 跨页边界：父在下一页时下行边悬垂标记', () => {
  const commits = [c('c2', 'c1')]
  const { items, laneCount } = layoutLanes(commits)
  assert.deepEqual(items[0].downEdges, [{ toSha: 'c1', toLane: 0, dangling: true }])
  // 下一页首个提交 c1 的上行边同样悬垂（子在前页）
  const next = [c('c1')]
  const nextLayout = layoutLanes(next)
  // c1 在下一页独立布局：无上行边来源行，子信息不在本页
  assert.deepEqual(nextLayout.items[0].upEdges, [])
  assert.equal(laneCount, 1)
})

test('TC-008-3 孤儿提交（无父）：不产生下行连边', () => {
  const commits = [c('a'), c('b')]
  const { items } = layoutLanes(commits)
  assert.deepEqual(items[0].downEdges, [])
  assert.deepEqual(items[1].downEdges, [])
  // a 无父即回收空槽，b 复用 lane0（两根互不相连，渲染为上下两个孤立节点）
  assert.deepEqual(
    items.map((x) => x.laneIndex),
    [0, 0]
  )
})

test('TC-008-1 WIP 虚拟节点：置顶虚线节点接 HEAD 提交', () => {
  const commits = [c('WIP', 'h1'), c('h1')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout, { wipSha: 'WIP' })
  assert.equal(lines[0].kind, 'wip')
  assert.equal(lines[0].slots[0].char, '○')
  assert.equal(lines[1].kind, 'commit')
  assert.equal(lines[1].slots[0].char, '●')
})

test('TC-008-1 颜色索引对色环取模（默认 8 色，可传入调色板长度）', () => {
  const commits = [c('m', 'a', 'b', 'c'), c('a', 'z'), c('b', 'z'), c('c', 'z'), c('z')]
  const layout8 = layoutLanes(commits)
  assert.deepEqual(
    layout8.items.map((x) => x.colorIndex),
    [0, 0, 1, 2, 0]
  )
  const layout3 = layoutLanes(commits, { paletteSize: 3 })
  assert.deepEqual(
    layout3.items.map((x) => x.colorIndex),
    [0, 0, 1, 2, 0]
  )
  // 第 3 lane 在 3 色环上回到 0：构造 4 lane 场景
  const wide = [c('m', 'a', 'b', 'd', 'e'), c('a', 'z'), c('b', 'z'), c('d', 'z'), c('e', 'z'), c('z')]
  const wide3 = layoutLanes(wide, { paletteSize: 3 })
  assert.deepEqual(
    wide3.items.map((x) => x.colorIndex),
    [0, 0, 1, 2, 0, 0]
  )
})

test('TC-008-2 空输入：零提交返回空布局', () => {
  const layout = layoutLanes([])
  assert.deepEqual(layout.items, [])
  assert.equal(layout.laneCount, 0)
  assert.deepEqual(buildGlyphLines([], layout).lines, [])
})

test('TC-008-1 多页拼接：整段重排时跨页边不再悬垂', () => {
  const page1 = [c('c2', 'c1')]
  const page2 = [c('c1')]
  const joined = layoutLanes([...page1, ...page2])
  assert.deepEqual(joined.items[0].downEdges, [{ toSha: 'c1', toLane: 0, dangling: false }])
})

test('TC-008-1 槽位着色：节点与竖线继承所在 lane 颜色', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const layout = layoutLanes(commits, { paletteSize: 8 })
  const { lines } = buildGlyphLines(commits, layout)
  // 肘形线 slot0（lane0 色）与 slot1（lane1 色）
  const elbow = lines[1].slots
  assert.equal(elbow[0].colorIndex, 0)
  assert.equal(elbow[1].colorIndex, 1)
  // a2 行的 lane1 竖线颜色 = 1
  assert.equal(lines[2].slots[1].colorIndex, 1)
})
