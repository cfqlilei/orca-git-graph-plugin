// TC-008: lane topology layout algorithm (plan §6.2.3 upper-region graph table and lane topology).
// Covers: linear / fork+merge / octopus merge (3 parents) / crossings / cross-page dangling edges /
// orphans / the WIP virtual node / palette wrap-around.
import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutLanes, buildGlyphLines } from '../src/logic/lane-layout.mjs'

/** Minimal commit row builder (parents order = git log %P order; first parent is the trunk). */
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
  // m(parents a2,b1) a2(parent a1) b1(parent a1) a1 — the git --graph equivalent shape
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const { items, laneCount } = layoutLanes(commits)
  assert.equal(laneCount, 2)
  assert.deepEqual(
    items.map((x) => x.laneIndex),
    [0, 0, 1, 0]
  )
  // m's two down edges: trunk a2 stays on lane0, fork b1 takes the new-high lane1
  assert.deepEqual(items[0].downEdges, [
    { toSha: 'a2', toLane: 0, dangling: false },
    { toSha: 'b1', toLane: 1, dangling: false }
  ])
  // b1 merges into a1's lane0 (lane1 is recycled immediately)
  assert.deepEqual(items[2].downEdges, [{ toSha: 'a1', toLane: 0, dangling: false }])
  // a1's up edges come from a2(lane0) and b1(lane1)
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
  // h(p f,g) g(p e1) f(p d1) e1(p c1) d1(p c1) c1 — two branches cross then converge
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
  // The next page's first commit c1 has equally dangling up edges (its child is on the previous page)
  const next = [c('c1')]
  const nextLayout = layoutLanes(next)
  // c1 is laid out independently on the next page: no up-edge source row, child info not on this page
  assert.deepEqual(nextLayout.items[0].upEdges, [])
  assert.equal(laneCount, 1)
})

test('TC-008-3 孤儿提交（无父）：不产生下行连边', () => {
  const commits = [c('a'), c('b')]
  const { items } = layoutLanes(commits)
  assert.deepEqual(items[0].downEdges, [])
  assert.deepEqual(items[1].downEdges, [])
  // a has no parent so its slot frees up and b reuses lane0 (two unconnected roots render as two isolated nodes)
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
  // The 3rd lane wraps back to 0 on a 3-color ring: build a 4-lane case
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
  // Elbow line slot0 (lane0 color) and slot1 (lane1 color)
  const elbow = lines[1].slots
  assert.equal(elbow[0].colorIndex, 0)
  assert.equal(elbow[1].colorIndex, 1)
  // The lane1 vertical on the a2 row has color 1
  assert.equal(lines[2].slots[1].colorIndex, 1)
})
