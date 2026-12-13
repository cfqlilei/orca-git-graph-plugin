import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildGlyphLines, layoutLanes, layoutSeed } from '../src/logic/lane-layout.mjs'
import { paletteFor } from '../src/graph/palette.mjs'
import { sceneOf } from '../src/graph/scene.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const palette = paletteFor('dark')
const c = (sha, ...parents) => ({ sha, parents })
const fork = [c('m', 'a', 'b'), c('a', 'x'), c('b', 'x'), c('x')]
const octopus = [c('m', 'a', 'b', 'd'), c('a', 'x'), c('b', 'x'), c('d', 'x'), c('x')]

function scene(commits, headSha = null, seed) {
  const layout = layoutLanes(commits, { headSha, seed })
  const { lines } = buildGlyphLines(commits, layout, { wipSha: 'WIP', headSha })
  return sceneOf(lines, palette)
}

test('TC-008 linear history has one centered node per 24px row', () => {
  const { rows, width, height } = scene([c('a', 'b'), c('b')], 'a')
  assert.equal(width, 22)
  assert.equal(height, 48)
  assert.deepEqual(rows.map(row => [row.circles[0].cx, row.circles[0].cy]), [[11, 12], [11, 36]])
  assert.equal(rows[0].paths.length, 1)
  assert.equal(rows[0].paths[0].color, rows[0].circles[0].fill)
  assert.equal(rows[1].paths.length, 1)
  assert.equal(rows[1].circles[0].r, 3.5)
})

test('TC-006 merge has a masked center, a common base with several children stays solid', () => {
  const { rows } = scene(fork)
  assert.deepEqual(rows[0].circles.map(circle => circle.r), [4.5, 2])
  assert.equal(rows[0].circles[1].fill, 'var(--panel-bg)')
  for (const row of rows.slice(1)) {
    assert.equal(row.circles.length, 1)
    assert.equal(row.circles[0].r, 3.5)
    assert.ok(row.circles[0].fill)
  }
})

test('TC-006 HEAD takes priority over merge even at page end', () => {
  const { rows } = scene(fork.slice(0, 1), 'm')
  assert.deepEqual(rows[0].circles.map(circle => circle.r), [6.5, 1.5])
  assert.equal(rows[0].circles[1].fill, 'var(--panel-bg)')
  assert.equal(rows[0].circles[0].fill, '#3794ff')
})

test('TC-007 WIP keeps an empty ring and a down arm ending on the following row', () => {
  const [wip, head] = scene([c('WIP', 'm'), ...fork], 'm').rows
  assert.equal(wip.circles.length, 1)
  assert.equal(wip.circles[0].fill, null)
  assert.equal(wip.circles[0].stroke, head.circles[0].fill)
  assert.equal(wip.circles[0].r, 3.5)
  assert.equal(wip.paths[0].d, 'M 11 15.5 V 24')
  assert.equal(wip.paths[0].color, wip.circles[0].stroke)
})

test('TC-009 octopus draws far arcs before near arcs and keeps strokes continuous through every row', () => {
  const { rows, width, laneCount } = scene(octopus, 'm')
  assert.equal(width, 44)
  assert.equal(laneCount, 3)
  assert.deepEqual(rows[0].paths.map(path => path.color), [palette.lane[1], palette.lane[0], palette.ref])
  const turns = rows[0].paths.filter(path => path.d.includes('A 11 11'))
  assert.equal(turns.length, 2)
  assert.match(turns[0].d, /A 11 11 0 0 1 33 24/)
  assert.match(turns[1].d, /A 11 11 0 0 1 22 24/)
  assert.ok(rows[1].paths.some(path => path.d === 'M 33 24 V 48'))
  assert.ok(rows[2].paths.some(path => path.d === 'M 33 48 V 72'))
  assert.equal(rows[3].circles[0].cx, 33)
  assert.equal(rows[4].paths.filter(path => path.d.includes('A 11 11')).length, 2)
  assert.deepEqual(rows[4].paths.filter(path => path.d.includes('A 11 11')).map(path => path.color).sort(), palette.lane.slice(0, 2).sort())
})

test('TC-009 lane compaction uses two 5px arcs and keeps the color of the shifted branch', () => {
  const { rows } = scene([c('m', 'a', 'b', 's'), c('a', 'x'), c('b', 'x'), c('x', 'z'), c('s', 'z'), c('z')], 'm')
  const shift = rows[3].paths.find(path => path.d.includes('A 5 5'))
  assert.equal(shift.d.match(/A 5 5/g).length, 2)
  assert.equal(shift.color, rows[4].circles[0].fill)
  assert.match(shift.d, /^M 33 72 .*22 89 V 96$/)
  assert.equal(rows[4].circles[0].cx, 22)
})

test('TC-005 page boundaries preserve every arc including convergent roots', () => {
  const prefix = layoutLanes(fork.slice(0, 3))
  const last = scene(fork.slice(3), null, layoutSeed(prefix))
  assert.equal(last.rows[0].paths.length, 2)
  assert.ok(last.rows[0].paths.some(path => path.d.startsWith('M 22 0 A 11 11')))
  assert.equal(last.rows[0].circles.length, 1)
  assert.equal(last.rows[0].circles[0].r, 3.5)
})

test('TC-003 no dimming, invalid coordinates or Bezier turns', () => {
  for (const row of scene(octopus, 'm').rows) {
    for (const path of row.paths) {
      assert.equal(path.strokeWidth, 1)
      assert.doesNotMatch(path.d, /NaN|undefined| C /)
      assert.equal('opacity' in path, false)
    }
    for (const circle of row.circles) assert.equal('opacity' in circle, false)
  }
})

test('TC-008 empty history and isolated commits have no dangling paths', () => {
  assert.deepEqual(scene([]), { width: 0, height: 0, laneCount: 0, rows: [] })
  for (const row of scene([c('a'), c('b')]).rows) assert.deepEqual(row.paths, [])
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

function pinnedScene(commits, mainlineSha, headSha = 'h') {
  const layout = layoutLanes(commits, { headSha, mainlineSha })
  const { lines } = buildGlyphLines(commits, layout, { wipSha: 'WIP', headSha })
  return sceneOf(lines, palette)
}

test('TC-005 mainline reservation is invisible before the tip and never produces incoming ink', () => {
  const commits = [c('h', 'x'), c('x', 'root'), c('b', 'root'), c('root')]
  const { rows } = pinnedScene(commits, 'b')
  assert.deepEqual(rows.map(row => row.circles[0].cx), [22, 22, 11, 11])
  assert.deepEqual(rows[0].paths.map(path => path.d), ['M 22 12 V 24'])
  assert.ok(rows[1].paths.every(path => path.d.startsWith('M 22 ')))
  assert.deepEqual(rows[2].paths.map(path => path.d), ['M 22 48 V 72', 'M 11 60 V 72'])
  const missing = pinnedScene([c('h'), c('x')], 'absent')
  assert.deepEqual(missing.rows.map(row => row.paths), [[], []])
  assert.deepEqual(missing.rows.map(row => row.circles[0].cx), [22, 22])
})

test('TC-005 mainline duplicate incoming paths bend to the one selected node without a fake vertical', () => {
  const { rows } = pinnedScene([c('h', 'a', 'b'), c('a', 'b'), c('b', 'r'), c('r')], 'b')
  assert.deepEqual(rows[2].circles.map(node => node.cx), [11])
  assert.deepEqual(rows[2].paths.map(path => path.d), [
    'M 22 48 A 11 11 0 0 1 11 60 H 11',
    'M 33 48 A 11 11 0 0 1 22 60 H 11',
    'M 11 60 V 72'
  ])
  assert.deepEqual(rows[2].paths.slice(0, 2).map(path => path.color), [palette.ref, palette.lane[0]])
  assert.equal(rows[3].circles[0].cx, 11)
})

test('TC-006 mainline WIP and HEAD render at the same x even if an unrelated commit intervenes', () => {
  const commits = [c('WIP', 'h'), c('b', 'r'), c('h', 'r'), c('r')]
  for (const [target, x] of [['h', 11], ['b', 22]]) {
    const { rows } = pinnedScene(commits, target)
    assert.deepEqual(rows[0].paths.map(path => path.d), [`M ${x} 15.5 V 24`])
    assert.ok(rows[1].paths.some(path => path.d === `M ${x} 24 V 48`))
    assert.equal(rows[2].circles[0].cx, x)
    assert.equal(rows[2].circles[0].r, 6.5)
    assert.equal(rows[3].circles[0].cx, 11)
  }
})
