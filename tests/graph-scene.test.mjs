// TC-001 SVG scene builder (REQ-002 / REQ-003): pure conversion from the lane glyph lines into
// SVG paths and circles at the host's own commit-graph geometry (F-007: 1px solid stroke, node
// r=3.5, 11px swimlane, 24px row). The geometry is pinned here so a regression is a failing
// assertion instead of a screenshot nobody compares.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sceneOf, SCENE_GEOMETRY } from '../src/graph/scene.mjs'

/** Dark-scheme palette stub: distinguishable color per lane index. */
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
  assert.equal(row.paths.length, 1, '单泳道行应只有一条路径')
  const [path] = row.paths
  assert.equal(path.d, 'M 5.5 0 L 5.5 24', '竖线贯穿整行（圆点覆盖中段）')
  assert.equal(path.color, PALETTE.lane[0], '线与点取同一 colorIndex 色板项')
  assert.equal(path.strokeWidth, SCENE_GEOMETRY.strokeWidth)
  assert.equal(path.strokeWidth, 1)
  assert.equal(path.opacity, 1)
})

test('TC-001-2 边界：跨泳道边产生肘线横段；同泳道边不产生任何横段', () => {
  // Row 0 is a node in lane 0; the elbow row below it shifts lane 0 to lane 1
  const lines = [
    commitLine('a', [0]),
    {
      kind: 'elbow',
      slots: [
        { char: '╰', colorIndex: 0, mask: 1 | 8 },
        { char: '╮', colorIndex: 1, mask: 2 | 4 }
      ]
    }
  ]
  const scene = sceneOf(lines, { slotPx: 11 }, PALETTE)
  assert.equal(scene.rows.length, 2)
  const elbow = scene.rows[1]
  assert.equal(elbow.y, 24)
  assert.equal(scene.height, 48)
  const withHorizontal = elbow.paths.filter((path) => hasHorizontal(path.d))
  assert.equal(withHorizontal.length, 2, '两条泳道各绘一段横臂')
  // Both arms run along the elbow band and together span the two lane centers
  for (const path of withHorizontal) {
    const arm = pairsOf(path.d).find(([from, to]) => from[1] === to[1] && from[0] !== to[0])
    assert.equal(arm[0][1], 24 + SCENE_GEOMETRY.elbowY, '横臂 y 落在肘线几何位置')
  }
  const xs = withHorizontal
    .flatMap((path) => pairsOf(path.d).filter(([from, to]) => from[1] === to[1]))
    .flatMap(([from, to]) => [from[0], to[0]])
  assert.equal(Math.min(...xs), 5.5, '横臂从源泳道中心起')
  assert.equal(Math.max(...xs), 16.5, '横臂到目标泳道中心止')
  // Same-lane pass-through: a single two-point vertical, no horizontal at all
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

test('TC-001 附带：WIP 节点为空心环取固定 WIP 色，merge 节点为空心环，普通节点实心', () => {
  const lines = [
    { kind: 'wip', sha: 'WIP', slots: [{ char: '○', colorIndex: 0, mask: 2 }] },
    { kind: 'commit', sha: 'm', slots: [{ char: '◎', colorIndex: 1, mask: 3 }] },
    { kind: 'commit', sha: 'p', slots: [{ char: '●', colorIndex: 2, mask: 3 }] }
  ]
  const scene = sceneOf(lines, { slotPx: 11 }, PALETTE)
  const wipCircle = scene.rows[0].circles[0]
  assert.equal(wipCircle.fill, null, 'WIP 节点为空心环')
  assert.equal(wipCircle.stroke, PALETTE.wip, 'WIP 节点取固定 WIP 色')
  assert.deepEqual(scene.rows[0].paths[0].d, 'M 5.5 12 L 5.5 24', 'WIP 无上臂：竖线只从节点向下')
  const mergeCircle = scene.rows[1].circles[0]
  assert.equal(mergeCircle.fill, null, 'merge 节点为空心环')
  assert.equal(mergeCircle.stroke, PALETTE.lane[1], 'merge 环与所在泳道同色')
  assert.equal(scene.rows[2].circles[0].fill, PALETTE.lane[2], '普通节点实心取泳道色')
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
