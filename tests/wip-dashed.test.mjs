// TC-001 WIP dashes contract (DP-20261203-01 REQ-001 / REQ-002 / REQ-004): the artifact marks the
// WIP row and the WIP node ring with host-token dashed CSS, while the refs connector and the node
// arms keep their solid stroke. The contract is read from the minified artifact, so every pattern
// tolerates esbuild's whitespace and selector spelling.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')

/**
 * Declarations of the one rule with this exact selector.
 * @param {string} selector literal selector, e.g. `.table-row.wip`
 * @returns {string}
 */
function declarations(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = html.match(new RegExp(`${escaped}\\{([^}]*)\\}`))
  assert.notEqual(match, null, `产物应含规则：${selector}`)
  return match[1]
}

/**
 * Declaration bodies of every rule whose selector starts with `selector` (a state class may own
 * descendant rules, e.g. `.table-row.dimmed > *:not(.graph-cell)`).
 * @param {string} selector literal selector prefix
 * @returns {string[]}
 */
function declarationsOf(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const blocks = [...html.matchAll(new RegExp(`${escaped}[^{}]*\\{([^}]*)\\}`, 'g'))].map((match) => match[1])
  assert.equal(blocks.length > 0, true, `产物应含规则：${selector}`)
  return blocks
}

test('TC-001-1 正常：WIP 行整行虚线外框取 --orca-primary 且不占盒模型', () => {
  const wipRow = declarations('.table-row.wip')
  assert.match(wipRow, /outline:1px dashed var\(--orca-primary,\s*#888\)/, 'WIP 行外框应为 --orca-primary 1px 虚线')
  assert.match(wipRow, /outline-offset:-1px/, '外框应内收 1px')
  assert.equal(wipRow.includes('border'), false, '外框不得使用 border（会占用盒模型）')
})

test('TC-001-2 边界：WIP 节点环虚线规则齐全，实线连接线与其他行类不受虚线影响', () => {
  const ring = declarations('.wip-node')
  assert.match(ring, /stroke:var\(--orca-primary,\s*#888\)/, 'WIP 环描边应取 --orca-primary')
  assert.match(ring, /stroke-width:1\.5px/, 'WIP 环描边宽度应覆盖为 1.5px')
  assert.match(ring, /stroke-dasharray:2\s+2/, 'WIP 环应为 2 2 虚线')
  for (const selector of ['.refs-link', '.refs-bridge']) {
    assert.equal(declarations(selector).includes('stroke-dasharray'), false, `${selector} 必须保持实线`)
  }
  const baseRow = html.match(/\.table-head,\s*\.table-row\{([^}]*)\}/)
  assert.notEqual(baseRow, null, '产物应含表头与行的基础网格规则')
  assert.equal(baseRow[1].includes('outline'), false, '基础行规则不得带外框')
  for (const selector of ['.table-row.selected', '.table-row.highlighted', '.table-row.dimmed']) {
    for (const decls of declarationsOf(selector)) {
      assert.equal(decls.includes('outline'), false, `${selector} 不得出现外框`)
    }
  }
})

test('TC-001-3 异常：行类标记 wip 已进产物且样式占位符已替换', () => {
  assert.equal(html.includes('" wip"'), true, '产物应含 WIP 行类标记 ` wip`')
  assert.equal(html.includes('/*__PANEL_CSS__*/'), false, '样式占位符应已被替换')
})
