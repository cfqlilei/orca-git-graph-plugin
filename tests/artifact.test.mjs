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

// ---- DP-20261201-02 (REQ-001 / REQ-002 / REQ-004): the upper scroll body hugs the region border,
// while the lower body and the panel frame keep their current padding ----

test('TC-001-4 正常：产物上区覆盖块贴边并允许横向滚动', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  assert.match(html, /\.upper-body\{[^}]*overflow-anchor:none[^}]*padding:0 0 6px/)
  assert.doesNotMatch(html, /\.upper-body\{[^}]*overflow-x:(?:hidden|clip|scroll)/)
  assert.match(html, /\.upper-body[^{}]*:hover::-webkit-scrollbar-thumb\{[^}]*background-color:color-mix/)
  // The last column's resize handle must sit fully inside the table: the 6px target keeps its
  // size, but its right edge no longer overhangs the table border, so the table cannot gain
  // horizontal scroll width (esbuild minified form, checked against the built artifact).
  assert.match(html, /\.col-head:last-child \.col-resize\{right:0\}/, '最后一列把手应收回表格右缘内')
})

test('TC-004-1 边界：面板左右留白缩至 4px，下区间距保持不变', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  // The shared rule keeps the vertical auto overflow and the 4px/6px padding the lower body uses.
  assert.match(html, /\.upper-body,\.lower-body\{[^}]*overflow:auto[^}]*padding:4px 6px 6px/, '共用规则应保留原滚动与内边距')
  // A standalone `.lower-body{` rule (preceded by a rule end or the start of the style block)
  // would mean the lower body got an override of its own; the shared selector's comma keeps the
  // upper body's `.upper-body{` override out of this probe.
  assert.equal(/(^|\})\.lower-body\{/.test(html), false, '下区不应有独立覆盖块')
  assert.match(html, /(^|\})body\{margin:0;padding:12px 4px;/, '面板外层内边距应为上下 12px、左右 4px')
})

test('TC-003-3 异常：产物含原生圆弧和节点几何且不残留肘线行', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  assert.equal(html.includes('elbow'), false, '产物不得残留 elbow 符号')
  assert.equal(html.includes('table-row elbow'), false, '产物不得残留肘线行类名')
  assert.match(html, /nodeRadius:3\.5,/, '节点半径应为 3.5px')
  assert.match(html, /ringStrokeWidth:1\.5[,}]/, '空心圆描边应为 1.5px')
  assert.match(html, /A (?:11|\$\{[^}]+\}) (?:11|\$\{[^}]+\}) 0 0/, '跨道使用圆弧')
})

test('TC-005-1 产物不淡化支线，顶部不再提供旧开关', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  assert.doesNotMatch(html, /\.table-row\.dimmed|dimExceptLane|dimmedShas/)
  assert.doesNotMatch(html, /onCaseToggle|onRegexToggle|onWidthPresetChange|onResetWidths|onColumnsMenu:/)
})

// ---- DP-20261201-08 (REQ-001 / REQ-002): the refs cell gains the same 4px left inset it already
// keeps on its right, and the refs header carries a column-level class whose name button starts on
// the same inset as the badges below. ----

test('TC-001-1 正常：产物含 refs 单元格左内边距与表头对齐规则', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  const refsCell = html.match(/\.refs-cell\{([^}]*)\}/)
  assert.notEqual(refsCell, null, '产物应含 .refs-cell 规则')
  assert.equal(refsCell[1].includes('padding-left:4px'), true, 'refs 单元格应有 4px 左内边距')
  assert.match(html, /\.col-head-refs \.col-name\{[^}]*padding-left:4px/, 'refs 表头应挂列级类名并带同一左内边距')
})

test('TC-001-2 边界：产物保留 refs 单元格右内边距', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  const refsCell = html.match(/\.refs-cell\{([^}]*)\}/)
  assert.notEqual(refsCell, null, '产物应含 .refs-cell 规则')
  assert.equal(refsCell[1].includes('padding-right:4px'), true, 'refs 单元格应保留 4px 右内边距')
})

// ---- WIP file list overlap: the lower body is the single scroll viewport, so its children keep
// their content height; a long WIP list then scrolls instead of squeezing the two change-group
// trees onto one another. ----

test('TC-014-1 正常：产物阻止变更区滚动容器子项收缩', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  // esbuild keeps the shorthand as written; the star combinator is escaped for the regex.
  assert.match(html, /\.lower-body>\*\{flex:0 0 auto\}/, '变更区滚动容器子项应保持内容高度')
})

test('TC-001：面板及控件复用宿主主题', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  const root = html.match(/:root\{([^}]*)\}/)?.[1] ?? ''
  assert.match(html, /\.notice\.warning\{[^}]*background:var\(--panel-header-bg\)/, '警告提示与面板底色应有层次')
  assert.match(root, /--panel-bg:\s*var\(--orca-card\)/)
  assert.match(root, /--panel-input-bg:\s*var\(--orca-muted\)/)
  assert.match(root, /--panel-popup-bg:\s*var\(--orca-popover\)/)
  assert.match(html, /body\{[^}]*background:var\(--panel-bg\)/)
  assert.match(html, /\.commit-input\{[^}]*background:var\(--panel-input-bg\)/)
  assert.match(html, /\.popup-menu\{[^}]*background:var\(--panel-popup-bg\)/)
})

test('TC-002：交互状态层次一致', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  const root = html.match(/:root\{([^}]*)\}/)?.[1].replace(/\s/g, '') ?? ''
  assert.ok(root.includes('--panel-header-bg:color-mix(insrgb,var(--orca-foreground)8.3%,var(--panel-bg))'))
  assert.ok(root.includes('--panel-hover-bg:var(--orca-accent)'))
  assert.ok(root.includes('--panel-selected-bg:color-mix(insrgb,var(--orca-primary)18%,var(--panel-bg))'))
})

test('TC-001：顶部工具栏静止与悬停使用宿主输入色的 45% 和 80%', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
  assert.match(css, /\.toolbar-action>button,\.toolbar input\.search,\.toolbar \.search-select-trigger\{background:color-mix\(in srgb,var\(--orca-input\) 45%,transparent\)/)
  assert.match(css, /:enabled:hover:not\(\.active\)\{background:color-mix\(in srgb,var\(--orca-input\) 80%,transparent\)/)
})

test('TC-001：仓库与分支选择器箭头靠右对齐', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  assert.match(html, /\.search-select-caret\{[^}]*margin-left:auto[;}]/, '选择器箭头应使用自动左外边距')
})

test('TC-007 图形列不再安装横向滚动条、滚轮拦截或滚动跟随', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  const table = readFileSync(join(repoRoot, 'src/view/CommitTable.tsx'), 'utf8')
  const cell = readFileSync(join(repoRoot, 'src/view/GraphCell.tsx'), 'utf8')
  assert.equal(/graph-scrollbar|graph-scrolling|graphScroll/.test(html), false)
  assert.equal(/graph-scroll|followAnchorRow|onWheel|addEventListener\(['"]wheel|requestAnimationFrame/.test(table), false)
  assert.equal(/translateX|props\.offset/.test(cell), false)
  assert.match(html, /\.graph-cell\{[^}]*clip-path:inset\(-1px 0 -1px -6px\)/)
})

test('Tab order follows both rows, with Project after Refresh and full dropdown labels', () => {
  const toolbar = readFileSync(join(repoRoot, 'src/view/RepoBar.tsx'), 'utf8')
  const picker = readFileSync(join(repoRoot, 'src/view/SearchSelect.tsx'), 'utf8')
  assert.match(toolbar, /<button\b[^>]*aria-label=\{label\}/)
  const controls = [...toolbar.matchAll(/(?:aria-?[Ll]abel|<ToolbarButton\b[^>]*\blabel)=\{props\.labels\.(\w+)\}/g)].map(match => match[1])
  assert.deepEqual(controls, ['repoSelect', 'fetchButton', 'refresh', 'project', 'branchSelect', 'searchLabel'])
  assert.match(picker, /title=\{props\.valueLabel\}/)
})
