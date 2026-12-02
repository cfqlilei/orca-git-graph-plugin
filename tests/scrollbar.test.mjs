// TC-001 scrollbar contract (REQ-001 / REQ-002 / REQ-003): the four scrolling surfaces share one
// token-derived scrollbar rule group — a 10px slot, a 6px thumb that stays transparent until the
// pointer is over the surface, and a transparent track — so the panel never paints the light
// classic scrollbar Chromium derives from the system colour scheme. The contract is read from the
// minified artifact, so every pattern tolerates esbuild's whitespace and selector spelling.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')

// All four scrolling containers must stay in the shared group; a new scroll surface joins here.
const GROUP = ':is\\(\\.upper-body,\\s*\\.lower-body,\\s*\\.row-menu,\\s*\\.search-select-list\\)'

/**
 * Declarations of the rule whose selector is the shared group plus `suffix`.
 * @param {string} suffix selector suffix after the group, e.g. `::-webkit-scrollbar`
 * @returns {string}
 */
function declarations(suffix) {
  const match = html.match(new RegExp(`${GROUP}${suffix}\\{([^}]*)\\}`))
  assert.notEqual(match, null, `产物应含滚动条规则：${suffix}`)
  return match[1]
}

test('TC-001-1 正常：四容器共用 :is 选择器组，10px 槽与 6px 滑块齐全', () => {
  const surfaces = declarations('')
  assert.match(surfaces, /scrollbar-width:auto/, '滚动容器应显式声明 scrollbar-width:auto')
  assert.match(surfaces, /scrollbar-color:auto/, '滚动容器应显式声明 scrollbar-color:auto')

  const slot = declarations('::-webkit-scrollbar')
  assert.match(slot, /width:10px/, '竖向滚动条槽宽应为 10px')
  assert.match(slot, /height:10px/, '横向滚动条槽高应为 10px')

  const track = html.match(
    new RegExp(`${GROUP}::-webkit-scrollbar-track,\\s*${GROUP}::-webkit-scrollbar-corner\\{([^}]*)\\}`)
  )
  assert.notEqual(track, null, '产物应含轨道与角落规则')
  assert.match(track[1], /background:transparent/, '轨道与角落应恒为透明')

  const thumb = declarations('::-webkit-scrollbar-thumb')
  for (const declaration of [
    'background-color:transparent',
    'border:2px solid transparent',
    'border-radius:3px',
    'background-clip:padding-box',
    'min-height:28px'
  ]) {
    assert.equal(thumb.includes(declaration), true, `滑块默认样式应含 ${declaration}`)
  }
})

test('TC-001-2 边界：悬停、滑块悬停与拖动三档颜色均由主题 token 派生', () => {
  assert.match(
    declarations(':hover::-webkit-scrollbar-thumb'),
    /color-mix\(in srgb,\s*var\(--orca-muted-foreground,\s*#999\)\s*34%,\s*transparent\)/,
    '容器悬停应使用 muted-foreground 34%'
  )
  assert.match(
    declarations('::-webkit-scrollbar-thumb:hover'),
    /color-mix\(in srgb,\s*var\(--orca-muted-foreground,\s*#999\)\s*48%,\s*transparent\)/,
    '滑块悬停应使用 muted-foreground 48%'
  )
  assert.match(
    declarations('::-webkit-scrollbar-thumb:active'),
    /color-mix\(in srgb,\s*var\(--orca-foreground,\s*#ddd\)\s*36%,\s*transparent\)/,
    '拖动应使用 foreground 36%'
  )
})

test('TC-001-3 异常：滚动条规则块不含浅色硬编码且占位符已替换', () => {
  const start = html.indexOf(':is(.upper-body')
  assert.notEqual(start, -1, '产物应含滚动条规则组')
  const end = html.indexOf('.refs-cell{', start)
  assert.equal(end > start, true, '滚动条规则组与 .refs-cell 规则之间应有边界')
  const region = html.slice(start, end)
  assert.equal(/#(?:ffffff|fff)\b|(?<![\w-])white(?![\w-])/i.test(region), false, '滚动条规则块不得含浅色硬编码')
  assert.equal(html.includes('/*__PANEL_CSS__*/'), false, '样式占位符应已被替换')
})
