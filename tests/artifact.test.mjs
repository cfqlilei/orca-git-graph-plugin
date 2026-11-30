// TC-010 artifact gate (REQ-001 / REQ-013): the shipped panel is a single self-contained HTML
// file. The browser client serves plugin frames with `default-src 'none'`, so any external,
// relative or protocol-relative reference silently fails there while the desktop guest keeps
// working — a capture-only check would never notice. These assertions are the guard.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stringsFor } from '../src/i18n.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Decode the bundle's `\uXXXX` escapes so CJK copy can be matched literally: the build emits
 * non-ASCII as escapes because esbuild's default charset is ascii.
 * @param {string} text artifact text
 * @returns {string}
 */
function decodeEscapes(text) {
  return text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
}

test('TC-010-1 正常：manifest 面板为 html 载体且产物存在', () => {
  const manifest = JSON.parse(readFileSync(join(repoRoot, 'orca-plugin.json'), 'utf8'))
  const panel = manifest.contributes.panels[0]
  assert.equal(panel.ui, 'html', '面板载体应为 html')
  assert.equal(panel.entry, 'panel.html', '入口应指向构建产物 panel.html')
  const artifact = join(repoRoot, panel.entry)
  assert.equal(existsSync(artifact), true, `产物应存在：${panel.entry}`)
  const html = readFileSync(artifact, 'utf8')
  assert.equal(html.includes('<div id="root">'), true, '产物应含 React 挂载点 #root')
  assert.equal(html.includes('/*__PANEL_JS__*/'), false, '构建占位符应已被替换')
  assert.equal(html.includes('/*__PANEL_CSS__*/'), false, '样式占位符应已被替换')
  assert.equal(html.includes('separator'), true, '产物应含列宽拖拽手柄（role="separator"）')
})

test('TC-010-2 边界：产物零外部与相对资源引用', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  const offenders = []
  for (const pattern of [/src\s*=\s*["']https?:/i, /href\s*=\s*["']https?:/i, /src\s*=\s*["']\.?\//i, /href\s*=\s*["']\.?\//i, /src\s*=\s*["']\/\//i]) {
    if (pattern.test(html)) {
      offenders.push(pattern.source)
    }
  }
  assert.deepEqual(offenders, [], `产物不得引用外部或相对资源：${offenders.join(', ')}`)
})

test('TC-010-3 异常：产物不含内联事件属性与构建期残留', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  // Inline handlers would need `unsafe-hashes` on the browser CSP and bypass the single
  // addEventListener path the view layer uses.
  const inlineHandler = /\son(click|change|input|load|error|submit)\s*=\s*["']/i
  assert.equal(inlineHandler.test(html), false, '产物不得含内联事件属性')
  assert.equal(/__PANEL_BUILD_ID__/.test(html), false, '构建标记应已写入')
})

test('TC-010-4 正常：产物提示文案不绑定视图，新文案存在旧文案缺席', () => {
  // The Chinese pack value is asserted exactly at its source: the old Chinese copy contains the
  // new one as a substring, so a plain `includes` on the artifact would pass for the wrong reason.
  assert.equal(stringsFor('zh-CN').ui.selectFileHint, '选择文件查看差异', '中文包提示应为通用文案')
  const html = decodeEscapes(readFileSync(join(repoRoot, 'panel.html'), 'utf8'))
  assert.equal(html.includes('Select a file to view its diff'), true, '产物应含新英文提示')
  assert.equal(html.includes('Select a file in the tree above'), false, '产物不应含旧英文提示')
  assert.equal(html.includes('在上方文件树中选择文件查看差异'), false, '产物不应含旧中文提示')
})
