// TC-001 SVG scene builder (REQ-002 / REQ-003): pure conversion from the lane glyph lines into
// SVG paths and circles at the host's own commit-graph geometry (F-007: 1px solid stroke, node
// r=3.5, 11px swimlane, 24px row). The geometry is pinned here so a regression is a failing
// assertion instead of a screenshot nobody compares.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sceneOf, SCENE_GEOMETRY } from '../src/graph/scene.mjs'
import { buildGlyphLines, layoutLanes } from '../src/logic/lane-layout.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Dark-scheme palette stub: distinguishable color per lane index plus the WIP ring color (plan TC-002). */
const PALETTE = {
  lane: ['#ffb000', '#dc267f', '#994f00', '#40b0a6', '#b66dff'],
  wip: '#ff6568'
}

/** A commit line whose non-null lanes are plain-commit nodes (up+down arms). */
function commitLine(sha, lanes) {
  return {
    kind: 'commit',
    sha,
    slots: lanes.map((lane) => (lane === null ? null : { char: '●', colorIndex: lane, mask: 3 }))
  }
}

/** Sub-paths of one `d` as absolute point pairs: [x1, y1, x2, y2, ...] per M/L pair. */
function pairsOf(d) {
  return d
    .split('M ')
    .slice(1)
    .map((part) => part.trim().split(' L ').map((point) => point.split(' ').map(Number)))
}

/** Whether any sub-path of `d` is horizontal (same y, different x). */
function hasHorizontal(d) {
  return pairsOf(d).some(([from, to]) => from[1] === to[1] && from[0] !== to[0])
}

/** Minimal commit row builder (parents order = git log %P order; first parent is the trunk). */
function c(sha, ...parents) {
  return { sha, parents }
}

/** Octopus merge fixture: m forks into a2/b1/c1 and all three merge back into a1. */
const OCTOPUS = [c('m', 'a2', 'b1', 'c1'), c('a2', 'a1'), c('b1', 'a1'), c('c1', 'a1'), c('a1')]

/** Fork+merge fixture: m forks into a2/b1, both merge back into a1. */
const FORK_MERGE = [c('m', 'a2', 'b1'), c('a2', 'a1'), c('b1', 'a1'), c('a1')]

/**
 * Lanes with a continuation below each row: every in-page down edge holds its target lane from
 * the source row down to the row above the parent (the region occupancy the renderer must ink).
 * @returns {Array<Set<number>>} per-row lane sets
 */
function occupancyBelow(commits, layout) {
  const index = new Map(commits.map((commit, i) => [commit.sha, i]))
  const occ = commits.map(() => new Set())
  for (let i = 0; i < commits.length; i++) {
    for (const edge of layout.items[i].downEdges) {
      const j = index.get(edge.toSha)
      if (j === undefined) {
        continue
      }
      occ[i].add(edge.toLane)
      for (let r = i + 1; r < j; r++) {
        occ[r].add(edge.toLane)
      }
    }
  }
  return occ
}

test('TC-001-1 正常：单泳道 commit 行 → 一条竖线 + 一个 r=3.5 圆点，点线同色', () => {
  const scene = sceneOf([commitLine('a', [0])], { slotPx: 11 }, PALETTE)
  assert.equal(scene.width, 11, '列宽 = 泳道数 × 槽宽')
  assert.equal(scene.height, 24, '行高 = 24')
  assert.equal(scene.laneCount, 1)
  assert.equal(scene.rows.length, 1)
  const row = scene.rows[0]
  assert.equal(row.y, 0, '首行 y = 0')
  // Node: lane center x, row top + 12, r 3.5, filled with the lane color
  assert.deepEqual(row.circles, [{ cx: 5.5, cy: 12, r: 3.5, fill: PALETTE.lane[0], stroke: null, opacity: 1 }])
  assert.equal(row.paths.length, 2, '节点双臂两段：上臂止于圆边框，下臂从圆边框到行底')
  const [up, down] = row.paths
  assert.equal(up.d, 'M 5.5 0 L 5.5 8.5', '上臂止于圆点边框（圆心上方 r=3.5）')
  assert.equal(down.d, 'M 5.5 15.5 L 5.5 24', '下臂起于圆点边框（圆心下方 r=3.5）')
  for (const path of row.paths) {
    assert.equal(path.color, PALETTE.lane[0], '线与点取同一 colorIndex 色板项')
    assert.equal(path.strokeWidth, SCENE_GEOMETRY.strokeWidth)
    assert.equal(path.strokeWidth, 1)
    assert.equal(path.opacity, 1)
  }
})

test('TC-001-2 边界：跨道边一条 path、单色 = 目标泳道色、含 1/4 圆弧', () => {
  assert.equal(SCENE_GEOMETRY.bendRadius, 4, '圆弧半径固定 4px')
  assert.equal('elbowY' in SCENE_GEOMETRY, false, '旧的肘线高度常量已删除')
  // Rightward link: starts on the source dot edge, runs on the row middle line, turns with a
  // quarter arc (sweep 1) into the target lane and drops to the row bottom — one single-color path
  const right = sceneOf(
    [
      { kind: 'commit', sha: 'a', slots: [{ char: '●', colorIndex: 0, mask: 2 }], links: [{ fromLane: 0, toLane: 1, colorIndex: 1 }] },
      { kind: 'commit', sha: 'p', slots: [null, { char: '│', colorIndex: 1, mask: 3 }] }
    ],
    { slotPx: 11 },
    PALETTE
  )
  const rightArcs = right.rows[0].paths.filter((path) => path.d.includes('A 4 4'))
  assert.equal(rightArcs.length, 1, `跨道边只画一条路径：${right.rows[0].paths.map((path) => path.d).join(' | ')}`)
  assert.equal(rightArcs[0].d, 'M 9 12 L 12.5 12 A 4 4 0 0 1 16.5 16 L 16.5 24')
  assert.equal(rightArcs[0].color, PALETTE.lane[1], '整条取目标泳道色')
  assert.equal(rightArcs[0].opacity, 1)
  // The node keeps its vertical only: no horizontal arm path remains on the source row
  assert.deepEqual(
    right.rows[0].paths.filter((path) => !path.d.includes('A 4 4')).map((path) => path.d),
    ['M 5.5 15.5 L 5.5 24'],
    '节点只剩向下竖臂，且起于圆点边框'
  )
  // Leftward link mirrors the geometry (sweep 0) and takes the left target lane color
  const left = sceneOf(
    [{ kind: 'commit', sha: 'b', slots: [null, { char: '●', colorIndex: 0, mask: 1 }], links: [{ fromLane: 1, toLane: 0, colorIndex: 0 }] }],
    { slotPx: 11 },
    PALETTE
  )
  const leftArc = left.rows[0].paths.find((path) => path.d.includes('A 4 4'))
  assert.equal(leftArc.d, 'M 13 12 L 9.5 12 A 4 4 0 0 0 5.5 16 L 5.5 24', '左向：反向圆弧')
  assert.equal(leftArc.color, PALETTE.lane[0], '左向整条取左侧目标泳道色')
  // A three-lane crossing is still one path: a single M, no seam in the middle
  const wide = sceneOf(
    [{ kind: 'commit', sha: 'c', slots: [{ char: '●', colorIndex: 0, mask: 2 }], links: [{ fromLane: 0, toLane: 2, colorIndex: 2 }] }],
    { slotPx: 11 },
    PALETTE
  )
  const wideArcs = wide.rows[0].paths.filter((path) => path.d.includes('A 4 4'))
  assert.equal(wideArcs.length, 1, `跨 3 泳道仍为单条路径：${wide.rows[0].paths.map((path) => path.d).join(' | ')}`)
  assert.equal((wideArcs[0].d.match(/M /g) ?? []).length, 1, '中段不得断点')
  assert.equal(wideArcs[0].color, PALETTE.lane[2])
  // Same-lane edges produce no link at all: a pure two-point vertical, no horizontal
  const plain = sceneOf([commitLine('b', [null, 1])], { slotPx: 11 }, PALETTE)
  for (const path of plain.rows[0].paths) {
    assert.equal(hasHorizontal(path.d), false, `同泳道边不得有横段：${path.d}`)
    assert.equal(pairsOf(path.d).length, 1, `同泳道边应为单段直线：${path.d}`)
  }
})

test('TC-001-3 异常：dimExceptLane 指向不存在的泳道 → 全部泳道正常透明度', () => {
  const lines = [commitLine('a', [0, 1])]
  const scene = sceneOf(lines, { slotPx: 11 }, PALETTE, { dimExceptLane: 9 })
  for (const path of scene.rows[0].paths) {
    assert.equal(path.opacity, 1, '不存在的目标泳道不得降透明度')
  }
  for (const circle of scene.rows[0].circles) {
    assert.equal(circle.opacity, 1)
  }
  // A valid target dims every other lane and keeps the target at full opacity
  const dimmed = sceneOf(lines, { slotPx: 11 }, PALETTE, { dimExceptLane: 1 })
  for (const path of dimmed.rows[0].paths) {
    const onTarget = pairsOf(path.d)[0][0][0] === 16.5
    assert.equal(path.opacity, onTarget ? 1 : SCENE_GEOMETRY.dimOpacity, `路径 ${path.d} 透明度`)
  }
  const targetCircle = dimmed.rows[0].circles.find((circle) => circle.cx === 16.5)
  assert.equal(targetCircle.opacity, 1)
  assert.equal(dimmed.rows[0].circles.find((circle) => circle.cx === 5.5).opacity, SCENE_GEOMETRY.dimOpacity)
})

test('TC-002-1 正常：WIP 圆点为 WIP 红实线环，竖臂仍取泳道色', () => {
  const lines = [
    { kind: 'wip', sha: 'WIP', slots: [{ char: '○', colorIndex: 0, mask: 2 }] },
    { kind: 'commit', sha: 'm', slots: [{ char: '◎', colorIndex: 1, mask: 3 }] },
    { kind: 'commit', sha: 'p', slots: [{ char: '●', colorIndex: 2, mask: 3 }] }
  ]
  const scene = sceneOf(lines, { slotPx: 11 }, PALETTE)
  const wipCircle = scene.rows[0].circles[0]
  assert.equal(wipCircle.fill, null, 'WIP 节点为空心环')
  assert.equal(wipCircle.stroke, PALETTE.wip, 'WIP 环描边取色板 wip 红')
  assert.equal('className' in wipCircle, false, '圆点不再携带 CSS 类钩子')
  assert.deepEqual(scene.rows[0].paths[0].d, 'M 5.5 15.5 L 5.5 24', 'WIP 无上臂：竖线只从圆边框向下')
  assert.equal(scene.rows[0].paths[0].color, PALETTE.lane[0], 'WIP 竖臂取所在泳道色')
  const mergeCircle = scene.rows[1].circles[0]
  assert.equal(mergeCircle.fill, null, 'merge 节点为空心环')
  assert.equal(mergeCircle.stroke, PALETTE.lane[1], 'merge 环与所在泳道同色')
  assert.equal('className' in mergeCircle, false, 'merge 环不携带 CSS 类钩子')
  assert.equal(scene.rows[2].circles[0].fill, PALETTE.lane[2], '普通节点实心取泳道色')
  assert.equal('className' in scene.rows[2].circles[0], false, '普通节点不携带 CSS 类钩子')
})

// ---- DP-20261201-06 (REQ-001): the node's own vertical stops on the circle border. A hollow ring
// (merge/fork ◎, WIP ○) is transparent inside, so ink reaching the center shows through it ----

test('TC-007-1 正常：节点圆内无泳道线墨迹，双臂止于圆点边框', () => {
  for (const char of ['●', '◎', '○']) {
    const scene = sceneOf([{ kind: 'commit', sha: 'n', slots: [{ char, colorIndex: 0, mask: 3 }] }], { slotPx: 11 }, PALETTE)
    const ys = scene.rows[0].paths.flatMap((path) => pairsOf(path.d).flat().map((point) => point[1]))
    const inside = ys.filter((y) => y > 12 - SCENE_GEOMETRY.nodeRadius && y < 12 + SCENE_GEOMETRY.nodeRadius)
    assert.deepEqual(inside, [], `${char} 节点圆内的墨迹端点必须为零`)
  }
})

test('TC-001 附带：泳道数取最宽行，槽宽变化只改宽度不改行高', () => {
  const lines = [commitLine('a', [0]), commitLine('b', [0, 1])]
  assert.equal(sceneOf(lines, { slotPx: 11 }, PALETTE).width, 22)
  assert.equal(sceneOf(lines, { slotPx: 16 }, PALETTE).width, 32)
  assert.equal(sceneOf(lines, { slotPx: 16 }, PALETTE).height, 48)
  assert.equal(sceneOf(lines, { slotPx: 16 }, PALETTE).rows[0].circles[0].cx, 8)
})

test('TC-001 附带：空输入产出零尺寸场景而不抛错', () => {
  const scene = sceneOf([], { slotPx: 11 }, PALETTE)
  assert.deepEqual(scene, { width: 0, height: 0, laneCount: 0, rows: [] })
})

// ---- DP-20261201-04 (REQ-003 / REQ-005): links carry their own target vertical, so continuity
// no longer depends on the next row (continuesBelow removed) ----

test('TC-006-1 正常：章鱼合并行每条跨道边自带目标竖段到行底，与下一行无缝相接', () => {
  const { lines } = buildGlyphLines(OCTOPUS, layoutLanes(OCTOPUS))
  const scene = sceneOf(lines, { slotPx: 11 }, PALETTE)
  const row0Arcs = scene.rows[0].paths.filter((path) => path.d.includes('A 4 4'))
  // Two cross-lane parents: the far lane is drawn first, each link colored by its target lane
  assert.deepEqual(
    row0Arcs.map((path) => path.d),
    ['M 9 12 L 23.5 12 A 4 4 0 0 1 27.5 16 L 27.5 24', 'M 9 12 L 12.5 12 A 4 4 0 0 1 16.5 16 L 16.5 24']
  )
  assert.deepEqual(
    row0Arcs.map((path) => path.color),
    [PALETTE.lane[2], PALETTE.lane[1]]
  )
  // The next row's lane verticals start on the row boundary: no seam, no next-row inspection
  const row1Paths = scene.rows[1].paths.map((path) => path.d)
  assert.ok(row1Paths.includes('M 16.5 24 L 16.5 48'), `lane1 竖线从行顶接续：${row1Paths.join(' | ')}`)
  assert.ok(row1Paths.includes('M 27.5 24 L 27.5 48'), `lane2 竖线从行顶接续：${row1Paths.join(' | ')}`)
})

test('TC-006-2 边界：竖线槽按竖向臂画整行，不读取下一行数据', () => {
  // An upward-only line slot still draws the full row segment; the scene never looks at row r+1
  const scene = sceneOf(
    [
      { kind: 'commit', sha: 'a', slots: [null, { char: '│', colorIndex: 1, mask: 1 }] },
      { kind: 'commit', sha: 'b', slots: [null, { char: '│', colorIndex: 1, mask: 3 }] }
    ],
    { slotPx: 11 },
    PALETTE
  )
  assert.deepEqual(
    scene.rows[0].paths.map((path) => path.d),
    ['M 16.5 0 L 16.5 24']
  )
  const source = readFileSync(join(repoRoot, 'src/graph/scene.mjs'), 'utf8')
  assert.equal(source.includes('continuesBelow'), false, '场景层不得再引用 continuesBelow')
})

test('TC-006-3 异常：被跨越泳道下方无延续时，连接线仍画到目标泳道行底', () => {
  const { lines } = buildGlyphLines(OCTOPUS, layoutLanes(OCTOPUS))
  // Row 3 (c1 lane2 → a1 lane0) crosses lane 1 after b1 merged away; lane 1 has nothing below
  assert.deepEqual(lines[3].links, [{ fromLane: 2, toLane: 0, colorIndex: 0 }])
  assert.equal(lines[4].slots[1], null, '被跨越泳道在下一行没有延续')
  const row3Paths = sceneOf(lines, { slotPx: 11 }, PALETTE).rows[3].paths.map((path) => path.d)
  assert.ok(row3Paths.includes('M 24 84 L 9.5 84 A 4 4 0 0 0 5.5 88 L 5.5 96'), `连接线自带目标竖段：${row3Paths.join(' | ')}`)
  assert.equal(row3Paths.some((d) => d.includes('16.5')), false, `被跨越泳道不再有任何竖段：${row3Paths.join(' | ')}`)
})

test('TC-006-4 回归：下方仍有延续的泳道，行内墨迹都到达行底', () => {
  for (const commits of [FORK_MERGE, OCTOPUS]) {
    const layout = layoutLanes(commits)
    const { lines } = buildGlyphLines(commits, layout)
    const scene = sceneOf(lines, { slotPx: 11 }, PALETTE)
    const occ = occupancyBelow(commits, layout)
    for (let r = 0; r < lines.length; r++) {
      for (const lane of occ[r]) {
        const x = lane * 11 + 5.5
        const bottom = (r + 1) * 24
        const paths = scene.rows[r].paths.map((path) => path.d)
        assert.ok(paths.some((d) => d.endsWith(`L ${x} ${bottom}`)), `行 ${r} 泳道 ${lane} 的墨迹必须到达行底 y=${bottom}：${paths.join(' | ')}`)
      }
    }
  }
})

// ---- DP-20261201-04 (REQ-001 / REQ-003 / REQ-004): one path per edge, target-lane color and
// opacity, deterministic draw order ----

test('TC-003-1 正常：章鱼三父行三条 path 三种颜色，长边在前', () => {
  const { lines } = buildGlyphLines(OCTOPUS, layoutLanes(OCTOPUS))
  const row0 = sceneOf(lines, { slotPx: 11 }, PALETTE).rows[0]
  // Two cross-lane links plus the node's down segment: three paths, three lane colors
  assert.equal(row0.paths.length, 3, `三父行应有三条 path：${row0.paths.map((path) => path.d).join(' | ')}`)
  assert.deepEqual(
    row0.paths.map((path) => path.color),
    [PALETTE.lane[2], PALETTE.lane[1], PALETTE.lane[0]]
  )
  assert.ok(row0.paths[0].d.includes('A 4 4'), '长边先画')
  assert.ok(row0.paths[1].d.includes('A 4 4'), '短边后画')
  assert.equal(row0.paths[2].d, 'M 5.5 15.5 L 5.5 24', '节点竖段最后画，且起于圆点边框')
})

test('TC-004-1 正常：连接线淡化跟随目标泳道', () => {
  const { lines } = buildGlyphLines(OCTOPUS, layoutLanes(OCTOPUS))
  const arcOpacities = (scene) => scene.rows[0].paths.filter((path) => path.d.includes('A 4 4')).map((path) => path.opacity)
  // Links are [lane2 far, lane1 near]; emphasis on lane1 keeps the near link solid only
  assert.deepEqual(arcOpacities(sceneOf(lines, { slotPx: 11 }, PALETTE, { dimExceptLane: 1 })), [SCENE_GEOMETRY.dimOpacity, 1])
  // Emphasis on lane2 keeps the far link solid only
  assert.deepEqual(arcOpacities(sceneOf(lines, { slotPx: 11 }, PALETTE, { dimExceptLane: 2 })), [1, SCENE_GEOMETRY.dimOpacity])
  // Emphasis on the source node lane dims both links (their target lanes differ from lane0)
  assert.deepEqual(arcOpacities(sceneOf(lines, { slotPx: 11 }, PALETTE, { dimExceptLane: 0 })), [SCENE_GEOMETRY.dimOpacity, SCENE_GEOMETRY.dimOpacity])
})

test('TC-005-1 正常：源码与类型声明零 continuesBelow / ARM_LEFT / ARM_RIGHT 残留', () => {
  const offenders = []
  for (const rel of ['src/graph/scene.mjs', 'src/logic/lane-layout.mjs', 'src/graph/scene.d.mts', 'src/logic/lane-layout.d.mts']) {
    const text = readFileSync(join(repoRoot, rel), 'utf8')
    for (const symbol of ['continuesBelow', 'ARM_LEFT', 'ARM_RIGHT']) {
      if (text.includes(symbol)) {
        offenders.push(`${rel}: ${symbol}`)
      }
    }
  }
  assert.deepEqual(offenders, [], `仍有残留：${offenders.join('; ')}`)
})
