// TC-001 WIP dashes contract (DP-20261203-01 v2 REQ-001 / REQ-002 / REQ-004): the WIP row turns
// the primary badge border and the connector (cell segment + grid-gap bridge) dashed in the host
// accent token, while a regular row keeps solid borders and the v1 whole-row outline is gone. The
// contract is read from the minified artifact, so every pattern tolerates esbuild's whitespace.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')

/**
 * Escaped literal selector.
 * @param {string} selector literal selector, e.g. `.table-row.wip`
 * @returns {string}
 */
function selectorPattern(selector) {
  return selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Declarations of the rule with this exact selector, null when the artifact carries no such rule.
 * The leading boundary keeps `.table-row.wip` from matching `.table-row.wip .badge-primary`.
 * @param {string} selector literal selector
 * @returns {string | null}
 */
function declarationsOrNull(selector) {
  const match = html.match(new RegExp(`(?:^|[},])${selectorPattern(selector)}\\{([^}]*)\\}`))
  return match === null ? null : match[1]
}

/**
 * Declarations of the one rule with this exact selector (fails when absent).
 * @param {string} selector literal selector
 * @returns {string}
 */
function declarations(selector) {
  const block = declarationsOrNull(selector)
  assert.notEqual(block, null, `产物应含规则：${selector}`)
  return block
}

test('TC-001-1 正常：WIP 主徽章边框与连接线为虚线，连接线段取泳道色渐变', () => {
  assert.match(declarations('.table-row.wip .badge-primary'), /border-style:\s*dashed/, 'WIP 主徽章边框应为 dashed')
  assert.match(
    declarations('.table-row.wip .refs-link,.table-row.wip .refs-bridge'),
    /repeating-linear-gradient\(90deg,\s*var\(--refs-link,\s*currentColor\)\s+0\s+3px,\s*transparent\s+3px\s+5px\)/,
    'Both WIP connector segments use a gradient with 3px dashes and 2px gaps'
  )
})

test('TC-001-2 边界：整行外框与 wip-node 规则已移除，普通主徽章保持实线', () => {
  const connector = declarations('.refs-link,.refs-bridge')
  assert.match(connector, /height:\s*var\(--refs-link-w\)/)
  assert.match(connector, /background:\s*var\(--refs-link,\s*currentColor\)/)
  const wholeRow = declarationsOrNull('.table-row.wip')
  assert.equal(wholeRow === null || wholeRow.includes('outline') === false, true, 'WIP 行不得再有整行外框')
  assert.equal(html.includes('.wip-node'), false, 'WIP 节点虚线规则应已删除')
  assert.equal(declarations('.badge-primary').includes('dashed'), false, '普通主徽章必须保持实线')
})

test('TC-001-3 异常：行类标记 wip 已进产物且样式占位符已替换', () => {
  assert.equal(html.includes('" wip"'), true, '产物应含 WIP 行类标记 ` wip`')
  assert.equal(html.includes('/*__PANEL_CSS__*/'), false, '样式占位符应已被替换')
})
