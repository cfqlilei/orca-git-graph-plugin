// TC-010 artifact gate (REQ-001 / REQ-013): the shipped panel is a single self-contained HTML
// file. The browser client serves plugin frames with `default-src 'none'`, so any external,
// relative or protocol-relative reference silently fails there while the desktop guest keeps
// working — a capture-only check would never notice. These assertions are the guard.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

// ---- DP-20261130-03 (REQ-001 / REQ-009): separator line always visible in the artifact, and the
// new header-menu / SHA-notice copy reaches the bundle ----

test('TC-001-1 正常：产物内联样式让分隔线常显低对比并在 hover/focus 提亮', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  // esbuild's CSS minifier writes the legacy one-colon form (`:after`), which browsers treat as
  // the same pseudo-element, so the contract is checked against either spelling.
  const sep = '\\.col-resize:{1,2}after\\s*\\{[^}]*'
  assert.match(html, new RegExp(`${sep}--orca-border`), '分隔线默认用边框色常显')
  assert.equal(new RegExp(`${sep}background:transparent`).test(html), false, '分隔线不再默认透明')
  assert.match(html, /\.col-resize:hover:{1,2}after\s*\{[^}]*--orca-ring/, 'hover 提亮为主色')
  assert.match(html, /\.col-resize:focus-visible:{1,2}after\s*\{[^}]*--orca-ring/, 'focus 提亮为主色')
})

test('TC-008-2 边界：产物含表头菜单与 SHA 提示条新文案', () => {
  const html = decodeEscapes(readFileSync(join(repoRoot, 'panel.html'), 'utf8'))
  // D-005: the guest denies the async clipboard API, so the notice keeps the manual-copy wording
  // and the new copy is the dismiss button, not a "copied" line.
  for (const copy of ['Show changes column', 'Columns', 'Dismiss']) {
    assert.equal(html.includes(copy), true, `产物应含文案：${copy}`)
  }
  assert.equal(html.includes('显示变更列'), true, '产物应含中文菜单文案')
})

// ---- DP-20261130-05 (REQ-005): the folder-workspace empty state reached the shipped artifact ----

test('TC-209-3 异常：产物含文件夹空态中英文案，证明视图改动已重建', () => {
  const html = decodeEscapes(readFileSync(join(repoRoot, 'panel.html'), 'utf8'))
  assert.equal(html.includes('Not a Git workspace'), true, '产物应含英文空态标题')
  assert.equal(html.includes('不是 Git 工作区'), true, '产物应含中文空态标题')
})

// ---- DP-20261201-01 (REQ-001 / REQ-004 / REQ-005): the footer path/remote row reached the artifact ----

test('TC-009-1 正常：产物含底部路径与远端新文案，不再含旧状态文案', () => {
  const html = decodeEscapes(readFileSync(join(repoRoot, 'panel.html'), 'utf8'))
  for (const copy of ['Copy workspace path', 'Copy remote URL', 'Show remote URL', 'Hide remote URL', 'Copied', 'Copy failed']) {
    assert.equal(html.includes(copy), true, `产物应含英文文案：${copy}`)
  }
  for (const copy of ['复制工作区路径', '复制远端地址', '展开远端地址', '收起远端地址', '已复制', '复制失败']) {
    assert.equal(html.includes(copy), true, `产物应含中文文案：${copy}`)
  }
  assert.equal(html.includes('Workspace loaded'), false, '旧英文状态文案应已移除')
  assert.equal(html.includes('已加载工作区'), false, '旧中文状态文案应已移除')
})
