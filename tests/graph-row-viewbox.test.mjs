// Red-light test: GraphCell's viewBox must be offset by the row's own y, or every row below the
// first is clipped. Seen in the real screenshot before the fix: only the first row painted a node,
// because the scene emits whole-scene y coordinates while the cell rendered `0 0 w 24`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SCENE_GEOMETRY, sceneOf } from '../src/graph/scene.mjs'
import { paletteFor } from '../src/graph/palette.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Linear history of three commits, one solid node per row. */
const lines = [
  { kind: 'wip', sha: 'WIP', slots: [{ char: '○', colorIndex: 0, mask: 2 }] },
  { kind: 'commit', sha: 'b', slots: [{ char: '●', colorIndex: 1, mask: 3 }] },
  { kind: 'commit', sha: 'a', slots: [{ char: '●', colorIndex: 1, mask: 1 }] }
]

test('TC-014-1 正常：每行的 viewBox 按该行 y 偏移，行高 26', async () => {
  const { rowViewBox } = await import('../src/graph/scene.mjs')
  const scene = sceneOf(lines, { slotPx: 14 }, paletteFor('light'))
  assert.equal(rowViewBox(scene.rows[0], 41), '0 0 41 26')
  assert.equal(
    rowViewBox(scene.rows[1], 41),
    `0 ${SCENE_GEOMETRY.rowPx} 41 26`,
    'the second row must start its viewBox at 26, or the whole row is clipped'
  )
  assert.equal(rowViewBox(scene.rows[2], 41), `0 ${SCENE_GEOMETRY.rowPx * 2} 41 26`)
})

test('TC-014-2 边界：每行至少有一个元素落在自己的 viewBox 内', async () => {
  const { rowViewBox } = await import('../src/graph/scene.mjs')
  const scene = sceneOf(lines, { slotPx: 14 }, paletteFor('dark'))
  for (const row of scene.rows) {
    const [minY, height] = [row.y, SCENE_GEOMETRY.rowPx]
    const ys = row.paths.flatMap((path) => pathYs(path.d)).concat(row.circles.map((c) => c.cy))
    assert.ok(
      ys.some((y) => y >= minY && y <= minY + height),
      `row at y=${row.y} has no element inside its viewBox ${rowViewBox(row, 41)}`
    )
  }
})

test('TC-014-3 异常：源码里 GraphCell 不得再把 viewBox 写死为 0 0', () => {
  const source = readFileSync(join(repoRoot, 'src/view/GraphCell.tsx'), 'utf8')
  assert.equal(
    /viewBox=\{`0 0 \$\{props\.width\} \d+`\}/.test(source),
    false,
    'GraphCell must call rowViewBox(row, width) instead of hard-coding an origin'
  )
  assert.equal(source.includes('rowViewBox'), true, 'GraphCell must reference rowViewBox')
})

/** Every y coordinate of a project-generated straight-line SVG path. */
function pathYs(d) {
  const ys = []
  for (const match of d.matchAll(/[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g)) {
    ys.push(Number(match[2]))
  }
  return ys
}
