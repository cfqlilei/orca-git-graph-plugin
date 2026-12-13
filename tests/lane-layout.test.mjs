// TC-008: lane topology layout algorithm (plan §6.2.3 upper-region graph table and lane topology).
// Covers: linear / fork+merge / octopus merge (3 parents) / crossings / cross-page dangling edges /
// orphans / the WIP virtual node / palette wrap-around.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildGlyphLines, LANE_ROW_PX, layoutLanes, layoutSeed } from '../src/logic/lane-layout.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Every source file under a plugin directory (residue gate input). */
function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(...walk(full))
    } else {
      out.push(full)
    }
  }
  return out
}

/** Minimal commit row builder (parents order = git log %P order; first parent is the trunk). */
function c(sha, ...parents) {
  return { sha, parents, refs: [] }
}

const fork = [c('m', 'a', 'b'), c('b', 'x'), c('a', 'x'), c('x', 'root'), c('root')]
const octopus = [c('m', 'a', 'b', 'd'), c('a', 'x'), c('b', 'x'), c('d', 'x'), c('x')]

test('TC-008 normal: one node per linear commit and no spare lanes', () => {
  const commits = [c('c3', 'c2'), c('c2', 'c1'), c('c1')]
  const layout = layoutLanes(commits)
  assert.equal(layout.laneCount, 1)
  assert.deepEqual(layout.items.map(item => item.laneIndex), [0, 0, 0])
  assert.deepEqual(layout.items.map(item => item.input.length), [0, 1, 1])
  assert.deepEqual(layout.items.map(item => item.output.length), [1, 1, 0])
  const { lines } = buildGlyphLines(commits, layout)
  assert.deepEqual(lines.map(line => line.kind), ['commit', 'commit', 'commit'])
  assert.deepEqual(lines.map(line => line.sha), ['c3', 'c2', 'c1'])
})

test('TC-004 first parent remains at the left even when the side branch reaches the base first', () => {
  const { items, laneCount } = layoutLanes(fork, { headSha: 'm' })
  assert.equal(laneCount, 2)
  assert.deepEqual(items.map(item => item.laneIndex), [0, 1, 0, 0, 0])
  assert.deepEqual(items[3].input.map(lane => lane.sha), ['x', 'x'])
  assert.deepEqual(items[3].output.map(lane => lane.sha), ['root'])
  assert.deepEqual(items.map(item => item.colorIndex), [-1, 0, -1, -1, -1])
})

test('TC-004 octopus preserves every parent in order until the common ancestor', () => {
  const { items, laneCount } = layoutLanes(octopus)
  assert.equal(laneCount, 3)
  assert.deepEqual(items.map(item => item.laneIndex), [0, 0, 1, 2, 0])
  assert.deepEqual(items[0].output.map(lane => lane.sha), ['a', 'b', 'd'])
  assert.deepEqual(items[4].input.map(lane => lane.sha), ['x', 'x', 'x'])
  assert.deepEqual(items[4].output, [])
})

test('TC-004 compact unrelated roots without stealing the next lane color', () => {
  const commits = [c('a', 'r'), c('b', 's'), c('r'), c('s'), c('orphan')]
  const { items } = layoutLanes(commits, { headSha: 'a' })
  assert.deepEqual(items.map(item => item.laneIndex), [0, 1, 0, 0, 0])
  assert.deepEqual(items[2].output, items[3].input)
  assert.equal(items[2].colorIndex, items[0].colorIndex)
  assert.equal(items[3].colorIndex, items[1].colorIndex)
  assert.deepEqual(items[4].input, [])
  assert.deepEqual(items[4].output, [])
})

test('TC-004 compaction never creates a gap after converging duplicates', () => {
  const commits = [c('m', 'a', 'b', 's'), c('a', 'x'), c('b', 'x'), c('x', 'z'), c('s', 'z'), c('z')]
  const { items } = layoutLanes(commits)
  assert.deepEqual(items.map(item => item.laneIndex), [0, 0, 1, 0, 1, 0])
  assert.equal(items[4].colorIndex, items[0].output[2].colorIndex)
  assert.deepEqual(items[3].output.map(lane => lane.sha), ['z', 's'])
})

test('TC-005 all page boundaries preserve pending edges, color rotation and width', () => {
  const cases = [fork, octopus, [c('WIP', 'm'), ...fork], [c('m', 'a', 'b'), c('b'), c('a', 'x', 'y'), c('y'), c('x')]]
  for (const commits of cases) {
    const options = { headSha: 'm', paletteSize: 2 }
    const full = layoutLanes(commits, options)
    for (let split = 0; split <= commits.length; split++) {
      const prefix = layoutLanes(commits.slice(0, split), options)
      const seed = layoutSeed(prefix)
      const snapshot = structuredClone(seed)
      const suffix = layoutLanes(commits.slice(split), { ...options, seed })
      assert.deepEqual(seed, snapshot)
      assert.deepEqual(suffix.items, full.items.slice(split))
      assert.equal(suffix.laneCount, full.laneCount)
      assert.deepEqual(layoutSeed(suffix), layoutSeed(full))
    }
  }
})

test('TC-005 dangling parents survive multiple pages including an empty page', () => {
  const first = layoutLanes([c('m', 'later', 'b')])
  const middle = layoutLanes([], { seed: layoutSeed(first) })
  assert.deepEqual(layoutSeed(first), layoutSeed(middle))
  const last = layoutLanes([c('b', 'x'), c('x'), c('later')], { seed: layoutSeed(middle) })
  assert.deepEqual(last.items.map(item => item.laneIndex), [1, 1, 0])
  assert.deepEqual(last.items[1].output, [first.items[0].output[0]])
})

test('TC-007 WIP gets one virtual row and passes its color to HEAD', () => {
  const commits = [c('WIP', 'm'), ...fork]
  const opts = { headSha: 'm', wipSha: 'WIP' }
  const { lines } = buildGlyphLines(commits, layoutLanes(commits, opts), opts)
  assert.equal(lines.length, commits.length)
  assert.deepEqual(lines.map(line => line.kind), ['wip', ...fork.map(() => 'commit')])
  assert.equal(lines[0].colorIndex, lines[1].colorIndex)
  assert.equal(lines[0].output[0].sha, 'm')
  assert.deepEqual(lines[1].input, lines[0].output)
})

test('TC-010 color rotation wraps without moving the current ref into the lane palette', () => {
  const commits = [c('m', 'a', 'b', 'c', 'd', 'e'), c('a'), c('b'), c('c'), c('d'), c('e')]
  const layout = layoutLanes(commits, { headSha: 'm', paletteSize: 3 })
  assert.deepEqual(layout.items.map(item => item.colorIndex), [-1, -1, 0, 1, 2, 0])
})

test('TC-008 empty history has no rows and no reserved lanes', () => {
  const layout = layoutLanes([])
  assert.deepEqual(layout.items, [])
  assert.equal(layout.laneCount, 0)
  assert.deepEqual(buildGlyphLines([], layout).lines, [])
})

test('TC-008 fixed geometry has no density tiers or emphasis lookup', async () => {
  const mod = await import('../src/logic/lane-layout.mjs')
  assert.equal(mod.LANE_SLOT_PX, 11)
  assert.equal(LANE_ROW_PX, 24)
  for (const key of ['laneTierGeometry', 'LANE_TIERS', 'laneOfSha']) assert.equal(key in mod, false)
})

test('TC-003-1 正常：src/ 与 worker/ 生产代码不含 elbow/ARM_CHARS/hasShift 残留', () => {
  const symbols = ['elbow', 'ARM_CHARS', 'hasShift']
  const offenders = []
  for (const file of [...walk(join(repoRoot, 'src')), ...walk(join(repoRoot, 'worker'))]) {
    const text = readFileSync(file, 'utf8')
    for (const symbol of symbols) {
      if (text.includes(symbol)) {
        offenders.push(`${file.slice(repoRoot.length + 1)}: ${symbol}`)
      }
    }
  }
  assert.deepEqual(offenders, [], `生产代码仍有肘线残留：${offenders.join('; ')}`)
})

test('TC-003-2 边界：样式与类型声明不再声明肘线行', () => {
  const css = readFileSync(join(repoRoot, 'src', 'view', 'panel.css'), 'utf8')
  assert.equal(css.includes('.table-row.elbow'), false, '样式不得再声明肘线行')
  const decls = readFileSync(join(repoRoot, 'src', 'logic', 'lane-layout.d.mts'), 'utf8')
  assert.equal(decls.includes("'elbow'"), false, 'GlyphLine.kind 联合不得含 elbow')
  assert.match(decls, /kind: 'commit' \| 'wip'/, 'GlyphLine.kind 只保留 commit/wip')
})

test('TC-010 upstream color survives parent joins and pagination without consuming a regular lane', () => {
  const opts = { headSha: 'm', upstreamSha: 'b' }
  const full = layoutLanes(octopus, opts)
  assert.deepEqual(full.items.map(item => item.colorIndex), [-1, -1, -2, 0, -1])
  assert.deepEqual(full.items[0].output.map(lane => lane.colorIndex), [-1, -2, 0])
  for (let split = 1; split < octopus.length; split++) {
    const seed = layoutSeed(layoutLanes(octopus.slice(0, split), opts))
    assert.deepEqual(layoutLanes(octopus.slice(split), { ...opts, seed }).items, full.items.slice(split))
  }
})

test('TC-010 upstream root, shared HEAD and unrelated remote decorations', () => {
  const commits = [c('h', 'r'), c('r')]
  assert.deepEqual(layoutLanes(commits, { headSha: 'h', upstreamSha: 'r' }).items.map(x => x.colorIndex), [-1, -1])
  for (const upstreamSha of ['h', null]) {
    assert.deepEqual(layoutLanes(commits, { headSha: 'h', upstreamSha }).items.map(x => x.colorIndex), [-1, -1])
  }
  const other = [{ ...c('a', 'x'), refs: ['origin/main'] }, c('x')]
  assert.deepEqual(layoutLanes(other, { headSha: 'h', upstreamSha: 'x' }).items.map(x => x.colorIndex), [0, 0])
})

test('TC-010 upstream changes the outgoing color only when a first parent exists', () => {
  const { items } = layoutLanes([c('h', 'a'), c('a', 'r'), c('r')], { headSha: 'h', upstreamSha: 'a' })
  assert.deepEqual(items.map(x => x.colorIndex), [-1, -2, -2])
  assert.equal(items[1].input[0].colorIndex, -1)
  assert.equal(items[1].output[0].colorIndex, -2)
})

test('TC-005 mainline reserves the first lane for a later tip and keeps the first-parent chain there', () => {
  const commits = [c('h', 'a'), c('a', 'base'), c('b', 'p', 's'), c('s', 'base'), c('p', 'base'), c('base')]
  const { items } = layoutLanes(commits, { mainlineSha: 'b', headSha: 'h' })
  assert.deepEqual(items.map(item => item.sha), commits.map(commit => commit.sha))
  assert.deepEqual(items.map(item => item.laneIndex), [1, 1, 0, 2, 0, 0])
  assert.deepEqual(items.map(item => item.colorIndex), [-1, -1, 0, 1, 0, 0])
  assert.deepEqual(items.at(-1).input.map(lane => lane.sha), ['base', 'base', 'base'])
  assert.deepEqual(layoutLanes(commits, { mainlineSha: null }), layoutLanes(commits))
})

test('TC-005 mainline inherits the incoming branch color when it has already merged', () => {
  const opts = { mainlineSha: 'b', headSha: 'm', upstreamSha: 'b' }
  const commits = [c('m', 'a', 'b'), c('a', 'x'), c('b', 'x'), c('x')]
  const { items } = layoutLanes(commits, opts)
  assert.deepEqual(items.map(item => item.laneIndex), [1, 1, 0, 0])
  assert.deepEqual(items.map(item => item.colorIndex), [-1, -1, -2, -2])
  const { items: roots } = layoutLanes([c('m', 'a', 'b'), c('b'), c('a')], { mainlineSha: 'b', headSha: 'm' })
  assert.deepEqual(roots.map(item => item.colorIndex), [-1, 0, -1])
  assert.deepEqual(roots.map(item => item.laneIndex), [1, 0, 0])
})

test('TC-006 mainline WIP always points at the real HEAD, sharing lane zero only for matching tips', () => {
  const commits = [c('WIP', 'h'), c('other', 'base'), c('b', 'base'), c('h', 'base'), c('base')]
  for (const [mainlineSha, expected] of [['h', [0, 1, 2, 0, 0]], ['b', [1, 2, 0, 1, 0]]]) {
    const opts = { mainlineSha, headSha: 'h', wipSha: 'WIP' }
    const { lines } = buildGlyphLines(commits, layoutLanes(commits, opts), opts)
    assert.deepEqual(lines.map(line => line.laneIndex), expected)
    assert.equal(lines[0].output[expected[0]].sha, 'h')
    assert.equal(lines[0].colorIndex, lines[3].colorIndex)
    assert.deepEqual(lines.filter(line => line.isHead).map(line => line.sha), ['h'])
    assert.equal(lines.filter(line => line.kind === 'wip').length, 1)
  }
})

test('TC-009 mainline seeds carry pending reservations and consumed tips across every page break', () => {
  const commits = [c('WIP', 'm'), c('m', 'a', 'b'), c('a', 'b'), c('b', 'p', 's'), c('s', 'p'), c('p'), c('other')]
  for (const mainlineSha of ['m', 'b', 'p', 'absent']) {
    const opts = { mainlineSha, headSha: 'm' }
    const full = layoutLanes(commits, opts)
    for (let i = 0; i <= commits.length; i++) {
      const seed = layoutSeed(layoutLanes(commits.slice(0, i), opts))
      const empty = layoutLanes([], { seed })
      const suffix = layoutLanes(commits.slice(i), { headSha: 'm', seed: layoutSeed(empty) })
      assert.deepEqual(suffix.items, full.items.slice(i))
      assert.deepEqual(layoutSeed(suffix), layoutSeed(full))
    }
  }
})
