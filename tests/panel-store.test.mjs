// TC-008 panel state machine (REQ-008 / REQ-010 / REQ-011): the html panel keeps its state in one
// pure reducer instead of 24 runtime atoms (F-008: an html panel has no mount() suite), so every
// transition the old panel performed is asserted here directly.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  initialPanelState,
  PERSIST_KEYS,
  reduce,
  restorePanelState
} from '../src/state/store.mjs'

/** Apply a sequence of actions to the initial state. */
function run(actions, state = initialPanelState()) {
  return actions.reduce((current, action) => reduce(current, action), state)
}

test('TC-008-1 正常：selectRow 更新 selectedSha 并清空 highlightSha；refHighlight 指向该行泳道', () => {
  const selected = run([
    { type: 'repoLoaded', repoKey: '', branchList: [] },
    { type: 'rowsLoaded', commits: [], highlightSha: 'tip' },
    { type: 'selectRow', sha: 'abc' }
  ])
  assert.equal(selected.selectedSha, 'abc')
  assert.equal(selected.highlightSha, null, '行选中清空定位高亮')
  assert.equal(selected.emphasizeLane, null)

  const highlighted = reduce(
    { ...selected, layoutLaneOf: { abc: 2 } },
    { type: 'refHighlight', sha: 'abc', lane: 2 }
  )
  assert.equal(highlighted.highlightSha, 'abc')
  assert.equal(highlighted.emphasizeLane, 2)
  // Pressing the same target again cancels both
  const cancelled = reduce(highlighted, { type: 'refHighlight', sha: 'abc' })
  assert.equal(cancelled.highlightSha, null)
  assert.equal(cancelled.emphasizeLane, null)
})

test('TC-008-1 附：shaPress 揭示全 SHA 并清空高亮；WIP 行显示工作区变更文案', () => {
  const pressed = run([{ type: 'selectRow', sha: 'abc' }, { type: 'shaPress', sha: 'abc', wipSha: 'WIP', wipLabel: 'Working changes' }])
  assert.equal(pressed.revealedSha, 'abc')
  assert.equal(pressed.selectedSha, 'abc')
  assert.equal(pressed.highlightSha, null)
  const wip = run([{ type: 'shaPress', sha: 'WIP', wipSha: 'WIP', wipLabel: 'Working changes' }])
  assert.equal(wip.revealedSha, 'Working changes')
})

test('TC-008-2 边界：重复选中同一行不触发重复加载；toggleRefsExpand 单行展开再按收起', () => {
  const once = run([{ type: 'selectRow', sha: 'abc' }])
  assert.equal(once.selectSeq, 1)
  const again = reduce(once, { type: 'selectRow', sha: 'abc' })
  assert.equal(again.selectSeq, 1, '重复选中同一行不递增加载序号')
  assert.equal(again, once, '重复选中返回原对象（不重渲染）')
  const other = reduce(once, { type: 'selectRow', sha: 'def' })
  assert.equal(other.selectSeq, 2)

  const expanded = reduce(once, { type: 'toggleRefsExpand', sha: 'abc' })
  assert.equal(expanded.expandedRefsSha, 'abc')
  const switched = reduce(expanded, { type: 'toggleRefsExpand', sha: 'def' })
  assert.equal(switched.expandedRefsSha, 'def', '单行展开：展开另一行收起前一行')
  const collapsed = reduce(switched, { type: 'toggleRefsExpand', sha: 'def' })
  assert.equal(collapsed.expandedRefsSha, null, '再按收起')
})

test('TC-008-3 异常：loadMore 在 nextCursor===null 时为无操作', () => {
  const state = { ...initialPanelState(), nextCursor: null }
  assert.equal(reduce(state, { type: 'loadMore' }), state, '无游标时 loadMore 原样返回')
  const withCursor = { ...state, nextCursor: 50 }
  assert.equal(reduce(withCursor, { type: 'loadMore' }).loadingMore, true)
})

test('TC-008-1 附：分页状态（loadPage 替换页窗口，older/newer 双向游标）', () => {
  const page = run([
    { type: 'loadPage', cursor: 50, rows: 1, nextCursor: 100 },
    { type: 'pageLoaded', nextCursor: 100 }
  ])
  assert.equal(page.pageStart, 50)
  assert.equal(page.nextCursor, 100)
  const newer = reduce(page, { type: 'loadPage', cursor: 0, rows: 1, nextCursor: 50 })
  assert.equal(newer.pageStart, 0)
})

test('TC-008-1 附：搜索状态（输入/大小写/正则开关/非法正则不发请求）', () => {
  const typed = run([{ type: 'searchInput', value: 'abc' }])
  assert.equal(typed.search, 'abc')
  assert.equal(typed.searchInvalid, false)
  const invalid = reduce(typed, { type: 'searchInvalid', error: 'bad' })
  assert.equal(invalid.searchInvalid, true)
  assert.equal(invalid.searchError, 'bad')
  const toggled = reduce(typed, { type: 'searchToggleCase' })
  assert.equal(toggled.caseSensitive, true)
  const regex = reduce(toggled, { type: 'searchToggleRegex' })
  assert.equal(regex.regexOn, true)
})

test('TC-008-1 附：下区状态（文件列表/选中文件/diff/模式/折叠目录）', () => {
  const loaded = run([
    { type: 'filesLoading' },
    { type: 'filesLoaded', files: [{ path: 'a', status: 'M' }], summary: { add: 1, mod: 1, del: 0 } }
  ])
  assert.equal(loaded.files.status, 'ready')
  const file = reduce(loaded, { type: 'selectFile', path: 'a' })
  assert.equal(file.selectedFile, 'a')
  assert.equal(file.diff.status, 'loading')
  const dir = reduce(file, { type: 'toggleDir', path: 'src' })
  assert.equal(dir.collapsedDirs.has('src'), true)
  const mode = reduce(dir, { type: 'setDiffMode', mode: 'inline' })
  assert.equal(mode.diffMode, 'inline')
})

test('TC-008-1 附：错误分级（noContext / hostTooOld 无重试 / hostUnavailable / readFailed）', () => {
  const noContext = reduce(initialPanelState(), { type: 'error', kind: 'noContext', detail: '' })
  assert.equal(noContext.error.kind, 'noContext')
  assert.equal(noContext.error.retryable, true)
  const tooOld = reduce(noContext, { type: 'error', kind: 'hostTooOld', detail: '' })
  assert.equal(tooOld.error.retryable, false, 'hostTooOld 不可重试')
  const failed = reduce(tooOld, { type: 'error', kind: 'readFailed', detail: 'boom' })
  assert.equal(failed.error.retryable, true)
  assert.equal(failed.error.detail, 'boom')
  assert.equal(reduce(failed, { type: 'clearError' }).error, null)
})

test('TC-008-1 附：仓库/分支切换重置会话状态', () => {
  const dirty = run([
    { type: 'selectRow', sha: 'abc' },
    { type: 'refHighlight', sha: 'abc', lane: 1 }
  ])
  const switched = reduce(dirty, { type: 'repoSwitch', repoKey: 'sub' })
  assert.equal(switched.repoKey, 'sub')
  assert.equal(switched.selectedSha, null)
  assert.equal(switched.highlightSha, null)
  assert.equal(switched.search, '')
  assert.equal(switched.files.status, 'idle')
})

test('TC-008-2 附：持久化恢复（5 个布局键；缺失或非法值走默认）', () => {
  assert.deepEqual(PERSIST_KEYS, [
    'layout.widthPreset',
    'layout.colWidths',
    'layout.upperCollapsed',
    'layout.lowerCollapsed',
    'layout.fileView',
    'layout.laneTier'
  ])
  const restored = restorePanelState({
    'layout.widthPreset': 'wide',
    'layout.colWidths': { refs: 200 },
    'layout.upperCollapsed': true,
    'layout.lowerCollapsed': true,
    'layout.fileView': 'list',
    'layout.laneTier': 1
  })
  assert.equal(restored.widthPreset, 'wide')
  assert.deepEqual(restored.colWidths, { refs: 200 })
  assert.equal(restored.upperCollapsed, true)
  assert.equal(restored.lowerCollapsed, true)
  assert.equal(restored.fileView, 'list')
  assert.equal(restored.laneTier, 1)
  // Missing and malformed values fall back to the defaults
  const defaults = restorePanelState({})
  assert.equal(defaults.widthPreset, 'normal')
  assert.deepEqual(defaults.colWidths, {})
  assert.equal(defaults.upperCollapsed, false)
  assert.equal(defaults.lowerCollapsed, false)
  assert.equal(defaults.fileView, 'tree')
  assert.equal(defaults.laneTier, 0)
  const malformed = restorePanelState({ 'layout.widthPreset': 'huge', 'layout.fileView': 'grid', 'layout.laneTier': 'x' })
  assert.equal(malformed.widthPreset, 'normal')
  assert.equal(malformed.fileView, 'tree')
  assert.equal(malformed.laneTier, 0)
})

test('TC-008-2 附：布局动作（预设/列宽覆盖/折叠/文件视图/泳道档位）写回状态', () => {
  const layout = run([
    { type: 'setWidthPreset', preset: 'compact' },
    { type: 'setColWidth', colId: 'refs', width: 180 },
    { type: 'setColWidth', colId: 'refs', width: null },
    { type: 'setColWidth', colId: 'author', width: 120 },
    { type: 'toggleUpperCollapsed' },
    { type: 'toggleLowerCollapsed' },
    { type: 'setFileView', view: 'list' },
    { type: 'cycleLaneTier', tierCount: 2 }
  ])
  assert.equal(layout.widthPreset, 'compact')
  assert.deepEqual(layout.colWidths, { author: 120 }, '覆盖 null 删除该列')
  assert.equal(layout.upperCollapsed, true)
  assert.equal(layout.lowerCollapsed, true)
  assert.equal(layout.fileView, 'list')
  assert.equal(layout.laneTier, 1)
  assert.equal(reduce(layout, { type: 'cycleLaneTier', tierCount: 2 }).laneTier, 0, '档位循环回绕')
})
