// TC-008: lane topology layout algorithm (plan §6.2.3 upper-region graph table and lane topology).
// Covers: linear / fork+merge / octopus merge (3 parents) / crossings / cross-page dangling edges /
// orphans / the WIP virtual node / palette wrap-around.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ARM_DOWN, ARM_LEFT, ARM_RIGHT, ARM_UP, buildGlyphLines, ELBOW_BOTTOM_PX, ELBOW_TOP_PX, HORZ_H_PX, LANE_ROW_PX, LANE_SLOT_PX, laneOfSha, layoutLanes, VERT_W_PX } from '../src/logic/lane-layout.mjs'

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
  // Node classes (DP-06 REQ-006): m merges two parents → '◎'; a1 forks two children → '◎';
  // plain commits stay '●'
  assert.deepEqual(
    lines.map((l) => l.slots.map((s) => (s == null ? null : s.char))),
    [
      ['◎', null],
      ['├', '╮'],
      ['●', '│'],
      ['│', '●'],
      ['├', '╯'],
      ['◎', null]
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
  // o merges three parents → '◎'; base forks three children → '◎'
  assert.deepEqual(
    lines.map((l) => l.slots.map((s) => (s == null ? null : s.char))),
    [
      ['◎', null, null],
      ['├', '┬', '╮'],
      ['●', '│', '│'],
      ['│', '●', '│'],
      ['├', '╯', '│'],
      ['│', null, '●'],
      ['├', '─', '╯'],
      ['◎', null, null]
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
  // h merges two parents → '◎'; c1 converges two children → '◎'; the crossing middles stay '●'
  assert.deepEqual(
    lines.map((l) => l.slots.map((s) => (s == null ? null : s.char))),
    [
      ['◎', null],
      ['├', '╮'],
      ['│', '●'],
      ['●', '│'],
      ['│', '●'],
      ['●', '│'],
      ['╰', '┤'],
      [null, '◎']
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

// ---- Revamp plan P3: arm masks for continuous Box-segment lane rendering (REQ-010) ----

test('TC-008(r)-1 竖向占用槽位带 UP|DOWN mask，节点槽位无 mask', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  // a2 row (index 2): slot1 is a pass-through vertical → mask UP|DOWN
  assert.equal(lines[2].slots[1].mask, ARM_UP | ARM_DOWN)
  // Node slots carry no mask (the node glyph is the row's own lane content)
  assert.equal(lines[0].slots[0].mask, undefined)
  assert.equal(lines[2].slots[0].mask, undefined)
})

test('TC-008(r)-2 分叉 elbow 槽位带拐角 mask 组合（半高竖段+横段可派生）', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  const elbow = lines[1].slots
  // slot0 '├' = UP|DOWN|RIGHT (trunk through + fork to the right)
  assert.equal(elbow[0].mask, ARM_UP | ARM_DOWN | ARM_RIGHT)
  assert.equal(elbow[0].char, '├')
  // slot1 '╮' = DOWN|LEFT (fork lane coming down, turning left toward the parent)
  assert.equal(elbow[1].mask, ARM_DOWN | ARM_LEFT)
  assert.equal(elbow[1].char, '╮')
  // Pure vertical elbow slot: '├' carries UP|DOWN|RIGHT (trunk through + merge stub)
  const elbow2 = lines[4].slots
  assert.equal(elbow2[0].mask, ARM_UP | ARM_DOWN | ARM_RIGHT)
  assert.equal(elbow2[0].char, '├')
  assert.equal(elbow2[1].mask, ARM_UP | ARM_LEFT)
  assert.equal(elbow2[1].char, '╯')
})

test('TC-008(r)-3 空 lane/单节点无竖臂：mask 不出现', () => {
  const commits = [c('only')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].slots[0].mask, undefined)
})

// ---- UI layout revamp 2 (P1): laneOfSha for the refs highlight → lane emphasis (REQ-003) ----

test('TC-005-1 正常：laneOfSha 返回目标 sha 的 lane 索引', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const layout = layoutLanes(commits)
  assert.equal(laneOfSha(layout, 'm'), 0)
  assert.equal(laneOfSha(layout, 'a2'), 0)
  assert.equal(laneOfSha(layout, 'b1'), 1)
  assert.equal(laneOfSha(layout, 'a1'), 0)
})

test('TC-005-2 边界：lane 0 是合法返回值（不与 null 混淆）', () => {
  const layout = layoutLanes([c('c1')])
  assert.equal(laneOfSha(layout, 'c1'), 0)
  assert.notEqual(laneOfSha(layout, 'c1'), null)
})

test('TC-005-3 异常：sha 不在 layout 中返回 null；空布局返回 null', () => {
  const layout = layoutLanes([c('c1')])
  assert.equal(laneOfSha(layout, 'missing'), null)
  assert.equal(laneOfSha(layoutLanes([]), 'c1'), null)
})

// ---- UI layout revamp 2 (P4): lane glyph geometry — thin 2px lines over the 24px row (REQ-006,
// DP-06 D-002 reverts revamp 2's 3px back to the VS Code Git Graph-like thin style) ----

test('TC-010-1 正常：竖线/横线厚度均为 2px', () => {
  assert.equal(VERT_W_PX, 2)
  assert.equal(HORZ_H_PX, 2)
})

test('TC-010-2 边界：elbow 上带+横线+下带高度和等于行高 24（10+2+12）', () => {
  assert.equal(ELBOW_TOP_PX + HORZ_H_PX + ELBOW_BOTTOM_PX, LANE_ROW_PX)
  assert.equal(LANE_ROW_PX, 24)
  assert.deepEqual([ELBOW_TOP_PX, HORZ_H_PX, ELBOW_BOTTOM_PX], [10, 2, 12])
})

test('TC-010-3 异常：lane 槽宽 12 仍容纳 2px 线（常量关系不回退）', () => {
  assert.equal(LANE_SLOT_PX, 12)
  assert.ok(LANE_SLOT_PX >= VERT_W_PX, '槽宽应不小于线宽')
  assert.ok(LANE_SLOT_PX >= HORZ_H_PX, '槽宽应不小于横线厚度')
})

// ---- Table redesign (DP-20261129-06 P1): node classes — merge/fork '◎', plain '●', WIP '○' ----

test('TC-006-2 正常：merge（≥2 父）与分叉点（≥2 子）分级为 ◎，普通为 ●', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  const commitLines = lines.filter((l) => l.kind === 'commit')
  // m merges two parents → '◎'
  assert.equal(commitLines[0].slots[0].char, '◎')
  // a2 / b1 plain → '●'
  assert.equal(commitLines[1].slots[0].char, '●')
  assert.equal(commitLines[2].slots[1].char, '●')
  // a1 forks two children → '◎'
  assert.equal(commitLines[3].slots[0].char, '◎')
})

test('TC-006-2 边界：页首提交的跨页子提交不可见时保持 ●（页内信息上限）', () => {
  // First page holds only c2; its child lives on the next page so no in-page children count
  const page = [c('c2', 'c1')]
  const layout = layoutLanes(page)
  const { lines } = buildGlyphLines(page, layout)
  assert.equal(lines[0].slots[0].char, '●')
})

test('TC-006-3 异常：WIP 虚拟节点优先分级为 ○（有父也不改环形）', () => {
  const commits = [c('WIP', 'h1'), c('h1')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout, { wipSha: 'WIP' })
  assert.equal(lines[0].slots[0].char, '○')
  assert.equal(lines[1].slots[0].char, '●')
})
