import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SCENE_GEOMETRY } from '../src/graph/scene.mjs'
import { LANE_PALETTE } from '../src/graph/palette.mjs'

const view = name => readFileSync(new URL('../src/view/' + name, import.meta.url), 'utf8')
const css = view('panel.css')

test('TC-001 轨道线与节点半径配合行高', () => {
  assert.equal(SCENE_GEOMETRY.strokeWidth, 1)
  assert.equal(SCENE_GEOMETRY.nodeRadius, 3.5)
  assert.equal(SCENE_GEOMETRY.ringStrokeWidth, 1.5)
  assert.equal(SCENE_GEOMETRY.rowPx, 26)
})

test('TC-002 双主题蓝紫绿橙玫红顺序一致', () => {
  assert.deepEqual(LANE_PALETTE.light, ['#246bd6', '#8853cd', '#188455', '#c16a16', '#c43d78'])
  assert.deepEqual(LANE_PALETTE.dark, ['#77adff', '#bc97ff', '#5dcf9a', '#f5aa60', '#f486b7'])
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
  assert.match(css, /\.toolbar > \*\s*\{[^}]*height:\s*30px/)
  assert.match(css, /\.file-row\s*\{[^}]*height:\s*24px/)
})

test('TC-007 提交、摘要和各类文件共用行数展示组件', () => {
  for (const name of ['CommitTable.tsx', 'LowerRegion.tsx', 'FileTree.tsx']) {
    assert.match(view(name), /<LineStats\b/)
  }
})
