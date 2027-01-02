import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { SCENE_GEOMETRY } from '../src/graph/scene.mjs'
import { LANE_PALETTE } from '../src/graph/palette.mjs'

const view = name => readFileSync(new URL('../src/view/' + name, import.meta.url), 'utf8')
const css = view('panel.css')

test('TC-001 轨道线与节点半径配合行高', () => {
  assert.equal(SCENE_GEOMETRY.strokeWidth, 1)
  assert.equal(SCENE_GEOMETRY.nodeRadius, 3.5)
  assert.equal(SCENE_GEOMETRY.ringStrokeWidth, 1.5)
  assert.equal(SCENE_GEOMETRY.rowPx, 24)
})

test('TC-002 双主题轨道色对齐原生图谱', () => {
  assert.deepEqual(LANE_PALETTE.light, ['#ffb000', '#dc267f', '#994f00', '#40b0a6', '#b66dff'])
  assert.deepEqual(LANE_PALETTE.dark, ['#ffb000', '#dc267f', '#ce9178', '#40b0a6', '#b66dff'])
})

test('TC-003 分支名称与提交信息可读', () => {
  assert.match(css, /\.badge\s*\{[^}]*font-size:\s*12px/)
  assert.match(css, /\.badge\s*\{[^}]*font-weight:\s*500/)
  assert.match(css, /^body\s*\{[^}]*font-size:\s*12px/m)
  assert.doesNotMatch(css, /\.(?:message-cell|sha-cell|file-path|file-open)\s*(?:,[^{]*)?\{[^}]*font-size\s*:/)
})

test('TC-004 面板使用宿主悬停颜色', () => {
  assert.match(css, /--panel-hover-bg:\s*var\(--orca-accent/)
})

test('TC-005 工具栏和文件行高度', () => {
  assert.match(css, /\.toolbar > \*\s*\{[^}]*height:\s*32px/)
  assert.match(css, /\.repo-picker,\s*\.project-picker\s*\{[^}]*--picker-row-height:\s*28px/)
  assert.match(css, /\.search-select-badge\s*\{[^}]*height:\s*16px/)
  assert.match(css, /\.file-row\s*\{[^}]*height:\s*24px/)
})

test('TC-007 提交、摘要和各类文件共用行数展示组件', () => {
  for (const name of ['CommitTable.tsx', 'LowerRegion.tsx', 'FileTree.tsx']) {
    assert.match(view(name), /<LineStats\b/)
  }
})

test('TC-001 文件统计与状态不受操作数量影响', () => {
  assert.match(css, /\.file-stat \.removed\s*\{[^}]*text-align:\s*right/)
  assert.match(css, /\.status\s*\{[^}]*text-align:\s*center/)
  assert.match(css, /\.status\s*\{[^}]*font-size:\s*12px/)
  assert.match(css, /\.file-row > \.row-actions\s*\{[^}]*justify-content:\s*flex-end/)
})

test('TC-003 主线选择器保留 HEAD 和真实分支，移除全部选项', () => {
  assert.doesNotMatch(view('RepoBar.tsx'), /branchAll/)
  assert.match(view('RepoBar.tsx'), /value: 'HEAD'/)
  assert.match(view('App.tsx'), /mainlineReveal/)
})

test('TC-008 重选同一主线可定位，重复选择仓库不重置主线', () => {
  assert.doesNotMatch(view('SearchSelect.tsx'), /option\.value !== props\.value/)
  assert.match(view('RepoBar.tsx'), /if \(!option\.repo \|\| key === selection\) return/)
})

test('TC-003 游离 HEAD 可重新定位，空仓库不触发定位', () => {
  assert.match(view('RepoBar.tsx'), /props\.branches\.length === 0 && !props\.hasHead/)
})

test('顶部仅根仓带标识，项目只显示项目和工作树名称', async () => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('..', import.meta.url)),
      loader: 'tsx',
      contents: `
        import { renderToStaticMarkup } from 'react-dom/server'
        import { RepoBar } from './src/view/RepoBar'
        import { repoOptionLabel, stringsFor } from './src/i18n.mjs'
        const labels = stringsFor('zh').ui
        export const render = (tree, relPath, boundWorkspaceId = null) => renderToStaticMarkup(
          <RepoBar bot={{defaultProjectId:'A', boundWorkspaceId, targets:[tree, {workspaceId:'other'}]}}
            workspaceId={tree.workspaceId} locale="zh" repoKey={relPath}
            repos={[{name:'repo', key:relPath, relPath}]} branches={[]} branchFilter="HEAD"
            repoLabelOf={r => repoOptionLabel('zh', r.name, r.relPath)} search=""
            labels={labels} />
        )
      `
    },
    jsx: 'automatic', bundle: true, write: false, platform: 'node', packages: 'external', format: 'cjs'
  })
  const component = { exports: {} }
  new Function('module', 'require', outputFiles[0].text)(component, createRequire(import.meta.url))
  const { render } = component.exports
  for (const [projectId, isMainWorktree, relPath, expected] of [
    ['A', true, '', ['根仓']],
    ['A', false, 'sub', []],
    ['B', true, 'sub', []],
    ['B', false, '', ['根仓']]
  ]) {
    const html = render({workspaceId:'w', projectId, projectName:'项目', displayName:'工作树', isMainWorktree}, relPath)
    const badges = [...html.matchAll(/<span class="search-select-badge"[^>]*>([^<]+)<\/span>/g)]
    assert.deepEqual(badges.map(match => match[1]), expected)
    assert.match(html, />项目 \/ 工作树</)
    assert.doesNotMatch(html, /默认|主树/)
    if (relPath) assert.ok(html.includes('repo（sub）'))
  }
  const bound = render({workspaceId:'w', projectId:'A', isMainWorktree:true}, '', 'w')
  assert.doesNotMatch(bound, /project-picker/)
  assert.match(bound, />根仓</)
})
