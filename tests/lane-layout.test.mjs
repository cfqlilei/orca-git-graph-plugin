// TC-008: lane topology layout algorithm (plan §6.2.3 upper-region graph table and lane topology).
// Covers: linear / fork+merge / octopus merge (3 parents) / crossings / cross-page dangling edges /
// orphans / the WIP virtual node / palette wrap-around.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ARM_DOWN, ARM_LEFT, ARM_RIGHT, ARM_UP, buildGlyphLines, LANE_ROW_PX, LANE_TIERS, laneOfSha, laneTierGeometry, layoutLanes, layoutSeed } from '../src/logic/lane-layout.mjs'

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

test('TC-008-2 跨页种子：页首提交沿上页期望槽位续接 lane 与颜色', () => {
  const page1 = [c('m', 'a1', 'b1'), c('a1', 'a0'), c('b1', 'b0')]
  const seed = layoutSeed(layoutLanes(page1))
  assert.deepEqual(seed.active, ['a0', 'b0'])
  assert.equal(seed.laneCount, 2)
  const page2 = [c('b0'), c('a0')]
  // Unseeded: both orphan roots recycle lane0 and the previous page's lane1 branch moves
  assert.deepEqual(
    layoutLanes(page2).items.map((item) => item.laneIndex),
    [0, 0]
  )
  // Seeded: b0 returns to lane1, a0 stays on lane0, the color follows the lane
  const seeded = layoutLanes(page2, { seed })
  assert.deepEqual(
    seeded.items.map((item) => item.laneIndex),
    [1, 0]
  )
  assert.deepEqual(
    seeded.items.map((item) => item.colorIndex),
    [1, 0]
  )
})

test('TC-008-2 跨页种子：laneCount 取上页下限，翻页时图形列不缩宽', () => {
  const seed = { active: ['p1', 'p2'], upEdges: [], laneCount: 4 }
  const layout = layoutLanes([c('p1'), c('p2')], { seed })
  assert.equal(layout.laneCount, 4)
})

test('TC-008-2 跨页种子：页首节点补上行臂并识别分叉环，页尾悬垂父补下行臂', () => {
  const seed = layoutSeed(layoutLanes([c('k1', 'p1'), c('k2', 'p1')]))
  assert.equal(seed.upEdges.length, 2)
  const page = [c('p1', 'x')]
  const layout = layoutLanes(page, { seed })
  // Both children sit on the previous page: the seeded up edges are kept dangling and make a fork ring
  assert.equal(layout.items[0].upEdges.length, 2)
  assert.ok(layout.items[0].upEdges.every((edge) => edge.dangling))
  const { lines } = buildGlyphLines(page, layout)
  assert.equal(lines[0].slots[0].char, '◎')
  assert.ok(lines[0].slots[0].mask & ARM_UP, '跨页子边应补上行臂')
  assert.ok(lines[0].slots[0].mask & ARM_DOWN, '悬垂父边应补下行臂')
})

test('TC-008-2 跨页种子：父提交在页内较深位置时上方补通栏竖线', () => {
  const seed = layoutSeed(layoutLanes([c('c1', 'p1')]))
  const page = [c('o1'), c('p1')]
  const layout = layoutLanes(page, { seed })
  assert.equal(layout.items[1].laneIndex, 0)
  const { lines } = buildGlyphLines(page, layout)
  // The first row is not the parent: seeded lane 0 runs from the page top down to the parent row
  assert.equal(lines[0].slots[0].char, '│')
  assert.equal(lines[0].slots[0].mask, ARM_UP | ARM_DOWN)
  assert.ok(lines[1].slots[0].mask & ARM_UP)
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

// ---- Revamp plan P3: arm masks for continuous Box-segment lane rendering ----

test('TC-008(r)-1 竖向占用槽位带 UP|DOWN mask，节点槽位带上下臂位（无横向臂位）', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  // a2 row (index 2): slot1 is a pass-through vertical → mask UP|DOWN
  assert.equal(lines[2].slots[1].mask, ARM_UP | ARM_DOWN)
  // Node slots carry up/down arm bits for the three-segment geometry: m heads the page (no up
  // arm), a2 connects both ways
  assert.equal(lines[0].slots[0].mask, ARM_DOWN)
  assert.equal(lines[2].slots[0].mask, ARM_UP | ARM_DOWN)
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

test('TC-008(r)-3 空 lane/单节点无竖臂：mask 归 0（透明占位段）', () => {
  const commits = [c('only')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].slots[0].mask, 0)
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

// ---- Lane-density tiers (REQ-014, plan §6.2.3 D-002): the tier only changes the slot width
// (11 ↔ 16); the stroke is always the host-spec 1px, so the table carries no line-width field ----

test('TC-010-1 正常：两档泳道几何 槽宽 11/16，线宽恒为 1', () => {
  assert.deepEqual(LANE_TIERS, [{ slotPx: 11 }, { slotPx: 16 }])
  for (let tier = 0; tier < LANE_TIERS.length; tier++) {
    const geo = laneTierGeometry(tier)
    assert.equal(geo.slotPx, LANE_TIERS[tier].slotPx)
    assert.equal(geo.linePx, undefined, '档位不再携带线宽字段')
  }
})

test('TC-010-2 边界：几何只含槽宽与半槽宽，行高恒 24', () => {
  assert.equal(LANE_ROW_PX, 24)
  for (const tier of [0, 1]) {
    const geo = laneTierGeometry(tier)
    assert.deepEqual(Object.keys(geo).sort(), ['halfSlotPx', 'slotPx'])
    assert.equal(geo.halfSlotPx, geo.slotPx / 2)
  }
  assert.equal(laneTierGeometry(0).slotPx, 11)
  assert.equal(laneTierGeometry(1).slotPx, 16)
})

test('TC-010-3 异常：档位索引取模归一化，NaN 落回档位 0', () => {
  assert.deepEqual(laneTierGeometry(2), laneTierGeometry(0))
  assert.deepEqual(laneTierGeometry(3), laneTierGeometry(1))
  assert.deepEqual(laneTierGeometry(-1), laneTierGeometry(1))
  assert.deepEqual(laneTierGeometry(-2), laneTierGeometry(0))
  assert.deepEqual(laneTierGeometry(NaN), laneTierGeometry(0))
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

// ---- Acceptance fixes (DP-20261129-07 P1): node classes and the unified lane color source
// (REQ-004); the SVG carrier draws nodes as circles, so only the class char and the arm mask
// remain in the line data ----

test('TC-003-1 正常：节点字形保留分类字符，节点几何由 SVG 场景按行高 24 派生', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const { lines } = buildGlyphLines(commits, layoutLanes(commits))
  const NODE = new Set(['●', '◎', '○'])
  const nodeChars = lines
    .filter((line) => line.kind === 'commit')
    .map((line) => line.slots.find((slot) => slot !== null && NODE.has(slot.char)).char)
  assert.deepEqual(nodeChars, ['◎', '●', '●', '◎'])
  assert.equal(LANE_ROW_PX, 24)
})

test('TC-003-2 边界：节点槽 mask 只含上下臂位（无 LEFT/RIGHT）', () => {
  const commits = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  for (const line of lines) {
    for (const slot of line.slots) {
      if (slot !== null && ['●', '◎', '○'].includes(slot.char)) {
        assert.equal(slot.mask & (ARM_LEFT | ARM_RIGHT), 0, '节点 mask 不应含横向臂位')
        assert.ok(['●', '◎', '○'].includes(slot.char))
      }
    }
  }
  // WIP virtual node heads the page: no up arm, down arm present
  const wipCommits = [c('WIP', 'h1'), c('h1')]
  const wipLayout = layoutLanes(wipCommits)
  const wipLines = buildGlyphLines(wipCommits, wipLayout, { wipSha: 'WIP' })
  assert.equal(wipLines.lines[0].slots[0].mask, ARM_DOWN)
})

test('TC-003-3 异常：孤立节点双臂皆缺 mask=0（占位段保持行几何）', () => {
  const commits = [c('only')]
  const layout = layoutLanes(commits)
  const { lines } = buildGlyphLines(commits, layout)
  assert.equal(lines[0].slots[0].mask, 0)
  assert.equal(lines[0].slots[0].char, '●')
})

test('TC-004-2 单元：节点槽 colorIndex 与竖线/肘线同取 laneIndex % paletteSize', () => {
  // Five-lane octopus topology (paletteSize 5): every slot color derives from the lane slot
  // (node rows that migrated across lanes included)
  const commits = [
    c('m', 'a', 'b', 'd', 'e', 'f'),
    c('a', 'z'),
    c('b', 'z'),
    c('d', 'z'),
    c('e', 'z'),
    c('f', 'z'),
    c('z')
  ]
  const layout = layoutLanes(commits, { paletteSize: 5 })
  assert.equal(layout.laneCount, 5)
  const { lines } = buildGlyphLines(commits, layout)
  const laneOf = new Map(layout.items.map((item) => [item.sha, item.laneIndex]))
  for (const line of lines) {
    line.slots.forEach((slot, laneIndex) => {
      if (slot === null) {
        return
      }
      assert.equal(slot.colorIndex, laneIndex % 5, '槽位颜色应为 laneIndex % paletteSize')
      if (['●', '◎', '○'].includes(slot.char)) {
        // Node color source = the row's lane slot derivation (not the item entry snapshot)
        assert.equal(slot.colorIndex, laneOf.get(line.sha) % 5)
      }
    })
  }
})
