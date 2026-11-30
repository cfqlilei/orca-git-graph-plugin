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
    { type: 'windowLoaded', blocks: [], commits: [], hasMoreOlder: false, windowSeed: null },
    { type: 'refHighlight', sha: 'tip', lane: 0 },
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

test('TC-008-3 异常：windowLoading 记录加载种类（older/newer/statistics），windowLoaded 落地后复位', () => {
  const idle = initialPanelState()
  assert.equal(idle.loadingKind, null, '初始空闲')
  const older = reduce(idle, { type: 'windowLoading', direction: 'older' })
  assert.equal(older.loadingKind, 'older')
  const newer = reduce(older, { type: 'windowLoading', direction: 'newer' })
  assert.equal(newer.loadingKind, 'newer', '方向切换与失败复位共用同一动作')
  const statistics = reduce(newer, { type: 'windowLoading', direction: 'statistics' })
  assert.equal(statistics.loadingKind, 'statistics', '统计重拉占用同一忙碌位')
  assert.equal(reduce(statistics, { type: 'windowLoading', direction: null }).loadingKind, null)
})

test('TC-008-1 附：窗口状态（windowLoaded 落地块/行/更旧可用/窗口种子并复位加载方向）', () => {
  const blockA = { start: 0, raw: 200, commits: [{ sha: 'h2', parents: [] }, { sha: 'h1', parents: [] }] }
  const loaded = run([
    { type: 'windowLoading', direction: 'older' },
    { type: 'refHighlight', sha: 'h2', lane: 0 },
    {
      type: 'windowLoaded',
      blocks: [blockA],
      commits: blockA.commits,
      hasMoreOlder: true,
      windowSeed: null,
      resetView: true
    }
  ])
  assert.deepEqual(loaded.blocks, [blockA])
  assert.deepEqual(loaded.commits.map((commit) => commit.sha), ['h2', 'h1'], 'commits 为窗口行的扁平结果')
  assert.equal(loaded.hasMoreOlder, true)
  assert.equal(loaded.windowSeed, null)
  assert.equal(loaded.loadingKind, null, '落地复位加载种类')
  assert.equal(loaded.highlightSha, null, 'windowLoaded 不再写一次性高亮（聚焦由 branchFilter 派生）')

  const highlighted = reduce(loaded, { type: 'refHighlight', sha: 'h1', lane: 1 })
  const expanded = reduce(highlighted, { type: 'toggleRefsExpand', sha: 'h1' })
  const appended = reduce(expanded, {
    type: 'windowLoaded',
    blocks: [...loaded.blocks, { start: 200, raw: 200, commits: [] }],
    commits: loaded.commits,
    hasMoreOlder: false,
    windowSeed: { active: ['x'], upEdges: [], laneCount: 1 }
  })
  assert.equal(appended.blocks.length, 2)
  assert.deepEqual(appended.windowSeed, { active: ['x'], upEdges: [], laneCount: 1 })
  assert.equal(appended.hasMoreOlder, false)
  assert.equal(appended.highlightSha, 'h1', '追加保留 refs 高亮（REQ-013）')
  assert.equal(appended.expandedRefsSha, 'h1', '追加保留展开行')
  assert.equal(appended.emphasizeLane, 1, '追加保留泳道强调')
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

test('TC-008-1 附：下区状态（文件列表/选中文件/打开差异错误/折叠目录）', () => {
  const loaded = run([
    { type: 'filesLoading' },
    { type: 'filesLoaded', files: [{ path: 'a', status: 'M' }], summary: { add: 1, mod: 1, del: 0 } }
  ])
  assert.equal(loaded.files.status, 'ready')
  const file = reduce(loaded, { type: 'selectFile', path: 'a' })
  assert.equal(file.selectedFile, 'a')
  const failed = reduce(file, { type: 'openFileDiffFailed', error: 'boom' })
  assert.equal(failed.openError, 'boom')
  const cleared = reduce(failed, { type: 'openFileDiffCleared' })
  assert.equal(cleared.openError, null)
  assert.equal(reduce(cleared, { type: 'openFileDiffCleared' }), cleared, '无错误时清空为空操作')
  const dir = reduce(cleared, { type: 'toggleDir', path: 'src' })
  assert.equal(dir.collapsedDirs.has('src'), true)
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

test('TC-014-1 正常：branchSwitch 重置搜索/选中/高亮/下区，保留分支列表与布局', () => {
  const branchList = [
    { name: 'main', sha: 'h1', isHead: true, ahead: 0, behind: 0, worktree: null },
    { name: 'feature', sha: 'f1', isHead: false, ahead: 0, behind: 0, worktree: null }
  ]
  const dirty = run([
    { type: 'repoLoaded', repoKey: '', branchList },
    { type: 'setWidthPreset', preset: 'wide' },
    { type: 'setColWidth', colId: 'refs', width: 200 },
    { type: 'windowLoaded', blocks: [{ start: 0, raw: 200, commits: [{ sha: 'h1', parents: [] }] }], commits: [{ sha: 'h1', parents: [] }], hasMoreOlder: false, windowSeed: null },
    { type: 'searchInput', value: 'abc' },
    { type: 'searchInvalid', error: 'bad regex' },
    { type: 'selectRow', sha: 'h1' },
    { type: 'refHighlight', sha: 'h1', lane: 0 },
    { type: 'toggleRefsExpand', sha: 'h1' },
    { type: 'shaPress', sha: 'h1', wipSha: 'WIP', wipLabel: 'Working changes' },
    { type: 'filesLoaded', files: [{ path: 'a.txt', status: 'M' }], summary: null },
    { type: 'selectFile', path: 'a.txt' },
    { type: 'openFileDiffFailed', error: 'boom' },
    { type: 'toggleDir', path: 'src' }
  ])
  const next = reduce(dirty, { type: 'branchSwitch', branch: 'feature' })
  assert.equal(next.branchFilter, 'feature', '筛选项切到具体分支')
  assert.equal(next.search, '', '搜索词清空')
  assert.equal(next.searchInvalid, false, '非法搜索标记清空')
  assert.equal(next.searchError, '', '搜索错误清空')
  assert.equal(next.selectedSha, null, '旧选中清空（默认选中由控制器重新落位）')
  assert.equal(next.highlightSha, null, '临时高亮清空')
  assert.equal(next.emphasizeLane, null, '泳道强调清空')
  assert.equal(next.expandedRefsSha, null, '展开行清空')
  assert.equal(next.revealedSha, null, 'SHA 提示清空')
  assert.equal(next.files.status, 'idle', '下区文件清空')
  assert.equal(next.selectedFile, null)
  assert.equal(next.openError, null)
  assert.equal(next.collapsedDirs.size, 0)
  assert.deepEqual(next.branchList, branchList, '分支列表保留（下拉仍要展示）')
  assert.equal(next.widthPreset, 'wide', '布局记忆保留')
  assert.deepEqual(next.colWidths, { refs: 200 })
})

test('TC-008-2 附：持久化恢复（六个布局键；缺失或非法值走默认）', () => {
  assert.deepEqual(PERSIST_KEYS, [
    'layout.widthPreset',
    'layout.colWidths',
    'layout.upperCollapsed',
    'layout.lowerCollapsed',
    'layout.fileView',
    'layout.laneTier',
    'layout.visibleColumns'
  ])
  const restored = restorePanelState({
    'layout.widthPreset': 'wide',
    'layout.colWidths': { refs: 200 },
    'layout.upperCollapsed': true,
    'layout.lowerCollapsed': true,
    'layout.fileView': 'list',
    'layout.laneTier': 1,
    'layout.visibleColumns': { changes: true }
  })
  assert.equal(restored.widthPreset, 'wide')
  assert.deepEqual(restored.colWidths, { refs: 200 })
  assert.equal(restored.upperCollapsed, true)
  assert.equal(restored.lowerCollapsed, true)
  assert.equal(restored.fileView, 'list')
  assert.equal(restored.laneTier, 1)
  assert.deepEqual(restored.visibleColumns, { changes: true })
  // Missing and malformed values fall back to the defaults
  const defaults = restorePanelState({})
  assert.equal(defaults.widthPreset, 'normal')
  assert.deepEqual(defaults.colWidths, {})
  assert.equal(defaults.upperCollapsed, false)
  assert.equal(defaults.lowerCollapsed, false)
  assert.equal(defaults.fileView, 'tree')
  assert.equal(defaults.laneTier, 0)
  assert.deepEqual(defaults.visibleColumns, { changes: false }, '变更列默认隐藏')
  const malformed = restorePanelState({
    'layout.widthPreset': 'huge',
    'layout.fileView': 'grid',
    'layout.laneTier': 'x',
    'layout.visibleColumns': { changes: 'yes' }
  })
  assert.equal(malformed.widthPreset, 'normal')
  assert.equal(malformed.fileView, 'tree')
  assert.equal(malformed.laneTier, 0)
  assert.deepEqual(malformed.visibleColumns, { changes: false }, '非布尔值回落默认')
  for (const bad of [null, [], 'changes', 1, true]) {
    assert.deepEqual(restorePanelState({ 'layout.visibleColumns': bad }).visibleColumns, { changes: false })
  }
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

// ---- DP-20261130-03 (REQ-004 / REQ-007): change-column visibility and the SHA notice lifecycle ----

test('TC-004-1 正常：变更列默认隐藏，toggleColumn 翻转并保持布尔结构', () => {
  const initial = initialPanelState()
  assert.deepEqual(initial.visibleColumns, { changes: false }, '默认隐藏变更列')
  const shown = reduce(initial, { type: 'toggleColumn', column: 'changes' })
  assert.deepEqual(shown.visibleColumns, { changes: true })
  const hidden = reduce(shown, { type: 'toggleColumn', column: 'changes' })
  assert.deepEqual(hidden.visibleColumns, { changes: false })
  // A restored layout seeds the reducer's starting point
  assert.deepEqual(initialPanelState({ visibleColumns: { changes: true } }).visibleColumns, { changes: true })
})

test('TC-004-3 异常：未知列 id 的 toggleColumn 被忽略（返回原对象）', () => {
  const state = initialPanelState()
  assert.equal(reduce(state, { type: 'toggleColumn', column: 'message' }), state)
  assert.equal(reduce(state, { type: 'toggleColumn' }), state)
  assert.deepEqual(state.visibleColumns, { changes: false })
})

test('TC-007-1 正常：dismissSha 清除提示', () => {
  const revealed = run([
    { type: 'selectRow', sha: 'abc' },
    { type: 'shaPress', sha: 'abc', wipSha: 'WIP', wipLabel: 'Working changes' }
  ])
  assert.equal(revealed.revealedSha, 'abc')
  const dismissed = reduce(revealed, { type: 'dismissSha' })
  assert.equal(dismissed.revealedSha, null)
})

test('TC-007-2 边界：切换选中行自动清除提示', () => {
  const revealed = run([
    { type: 'selectRow', sha: 'abc' },
    { type: 'shaPress', sha: 'abc', wipSha: 'WIP', wipLabel: 'Working changes' }
  ])
  const moved = reduce(revealed, { type: 'selectRow', sha: 'def' })
  assert.equal(moved.selectedSha, 'def')
  assert.equal(moved.revealedSha, null, '切行清除提示条')
  // Re-pressing the same row keeps the notice (selectRow is a no-op there)
  const same = reduce(revealed, { type: 'selectRow', sha: 'abc' })
  assert.equal(same.revealedSha, 'abc')
})

test('TC-007-3 异常：无提示时关闭不改变状态', () => {
  const state = initialPanelState()
  assert.equal(reduce(state, { type: 'dismissSha' }), state)
})

// ---- DP-20261130-05 (REQ-003 / REQ-007): a workspace switch resets the session, keeps the layout ----

/** One loaded workspace with every session field dirty (search, filter, selection, lower region). */
function dirtySession() {
  return run([
    { type: 'workspace', workspaceId: 'ws-1' },
    { type: 'reposLoaded', repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head: 'h1', isSubmodule: false }] },
    { type: 'repoSelected', repoKey: '' },
    { type: 'repoLoaded', repoKey: '', branchList: [{ name: 'main', sha: 'h1', isHead: true, ahead: 0, behind: 0, worktree: null }] },
    {
      type: 'windowLoaded',
      blocks: [
        {
          start: 0,
          raw: 200,
          commits: [{ sha: 'h1', parents: [], refs: ['main'], message: 'first', author: 'A', email: 'a@e', date: '', statistics: null }]
        }
      ],
      commits: [{ sha: 'h1', parents: [], refs: ['main'], message: 'first', author: 'A', email: 'a@e', date: '', statistics: null }],
      hasMoreOlder: true,
      windowSeed: { active: ['gone'], upEdges: [], laneCount: 1 },
      highlightSha: 'h1'
    },
    { type: 'wipLoaded', wip: { files: [{ path: 'w.txt', staged: null, unstaged: 'M', untracked: false }], summary: { add: 0, mod: 1, del: 0 }, branchInfo: null } },
    { type: 'branchSwitch', branch: 'main' },
    { type: 'searchInput', value: 'abc' },
    { type: 'windowLoading', direction: 'older' },
    { type: 'selectRow', sha: 'h1' },
    { type: 'filesLoaded', files: [{ path: 'a.txt', status: 'M', add: 1, del: 1 }], summary: { add: 1, mod: 1, del: 0 } },
    { type: 'selectFile', path: 'a.txt' },
    { type: 'openFileDiffFailed', error: 'boom' },
    { type: 'toggleDir', path: 'src' }
  ])
}

test('TC-204-1 正常：workspaceReset 清空上一个工作区的会话状态', () => {
  const reset = reduce(dirtySession(), { type: 'workspaceReset' })
  assert.equal(reset.workspaceId, null)
  assert.deepEqual(reset.repos, [])
  assert.equal(reset.repoKey, null)
  assert.deepEqual(reset.branchList, [])
  assert.equal(reset.branchFilter, 'all')
  assert.deepEqual(reset.commits, [])
  assert.deepEqual(reset.blocks, [], '窗口块清空')
  assert.equal(reset.windowSeed, null, '窗口种子清空')
  assert.equal(reset.hasMoreOlder, false)
  assert.equal(reset.wip, null)
  assert.equal(reset.loading, false)
  assert.equal(reset.loadingKind, null, '加载种类复位')
  assert.equal(reset.error, null)
  assert.equal(reset.search, '')
  assert.equal(reset.selectedSha, null)
  assert.equal(reset.highlightSha, null)
  assert.equal(reset.emphasizeLane, null)
  assert.equal(reset.expandedRefsSha, null)
  assert.equal(reset.revealedSha, null)
  assert.equal(reset.files.status, 'idle')
  assert.deepEqual(reset.files.files, [])
  assert.equal(reset.selectedFile, null)
  assert.equal(reset.openError, null)
  assert.equal(reset.collapsedDirs.size, 0)
  assert.equal(reset.folderWorkspace, false)
})

test('TC-204-2 边界：非法正则的标记与错误文案一并清空', () => {
  const invalid = reduce(dirtySession(), { type: 'searchInvalid', error: 'bad regex' })
  assert.equal(invalid.searchInvalid, true, '前置：红框已亮')
  const reset = reduce(invalid, { type: 'workspaceReset' })
  assert.equal(reset.searchInvalid, false)
  assert.equal(reset.searchError, '')
})

test('TC-204-3 异常：新工作区为空仓时重置后选择与下区保持空闲', () => {
  const empty = run([
    { type: 'workspace', workspaceId: 'ws-2' },
    { type: 'repoSelected', repoKey: 'sub' },
    { type: 'windowLoaded', blocks: [], commits: [], hasMoreOlder: false, windowSeed: null },
    { type: 'clearSelection' }
  ])
  const reset = reduce(empty, { type: 'workspaceReset' })
  assert.equal(reset.workspaceId, null)
  assert.equal(reset.selectedSha, null)
  assert.equal(reset.files.status, 'idle')
  assert.equal(reset.openError, null)
  assert.equal(reset.folderWorkspace, false)
})

/** Non-default layout fields a workspace switch must keep (persisted memory + panel preferences). */
const LAYOUT_KEYS = ['widthPreset', 'colWidths', 'upperCollapsed', 'lowerCollapsed', 'fileView', 'laneTier', 'visibleColumns']

/** A loaded workspace on top of non-default layout values. */
function laidOutSession() {
  return run([
    { type: 'setWidthPreset', preset: 'wide' },
    { type: 'setColWidth', colId: 'refs', width: 200 },
    { type: 'toggleUpperCollapsed' },
    { type: 'toggleLowerCollapsed' },
    { type: 'setFileView', view: 'list' },
    { type: 'cycleLaneTier', tierCount: 2 },
    { type: 'toggleColumn', column: 'changes' },
    { type: 'workspace', workspaceId: 'ws-1' }
  ])
}

test('TC-205-1 正常：workspaceReset 保留全部布局偏好', () => {
  const base = laidOutSession()
  const reset = reduce(base, { type: 'workspaceReset' })
  assert.equal(reset.workspaceId, null, '前置：重置已生效')
  for (const key of LAYOUT_KEYS) {
    assert.equal(reset[key], base[key], `布局字段 ${key} 不得随切换重置`)
  }
})

test('TC-205-2 边界：主题与搜索输入模式偏好不随切换重置', () => {
  // The in-panel diff (and its mode) is gone (E-001 / D-003), so theme is the user setting left.
  const base = run([
    { type: 'setTheme', theme: 'light' },
    { type: 'searchToggleCase' },
    { type: 'searchToggleRegex' },
    { type: 'workspace', workspaceId: 'ws-1' }
  ])
  const reset = reduce(base, { type: 'workspaceReset' })
  assert.equal(reset.workspaceId, null, '前置：重置已生效')
  assert.equal(reset.theme, 'light')
  assert.equal(reset.caseSensitive, true)
  assert.equal(reset.regexOn, true)
})

test('TC-205-3 异常：folderWorkspace 只改 workspaceId 与 folderWorkspace，布局保留', () => {
  const base = laidOutSession()
  const folder = reduce(base, { type: 'folderWorkspace', workspaceId: 'folder:ws-2' })
  assert.equal(folder.workspaceId, 'folder:ws-2')
  assert.equal(folder.folderWorkspace, true)
  for (const key of LAYOUT_KEYS) {
    assert.equal(folder[key], base[key], `布局字段 ${key} 不得随文件夹空态变化`)
  }
  const changed = Object.keys(folder)
    .filter((key) => folder[key] !== base[key])
    .sort()
  assert.deepEqual(changed, ['folderWorkspace', 'workspaceId'], '文件夹态只切换这两个字段')
})

// ---- DP-20261201-01 (REQ-001 / REQ-007): footer workspace path and remote metadata ----

test('TC-001 状态：初始字段为空，workspaceLocation / remoteLoaded 写入对应字段', () => {
  const initial = initialPanelState()
  assert.equal(initial.workspacePath, null)
  assert.equal(initial.remoteUrl, null)
  assert.equal(initial.remoteRepoKey, null)
  const located = reduce(initial, { type: 'workspaceLocation', path: '/work/repo' })
  assert.equal(located.workspacePath, '/work/repo')
  const remote = reduce(located, { type: 'remoteLoaded', repoKey: 'sub', url: 'git@example.com:me/repo.git' })
  assert.equal(remote.remoteUrl, 'git@example.com:me/repo.git')
  assert.equal(remote.remoteRepoKey, 'sub')
  // A failed remote read records the key and clears the address
  const failed = reduce(remote, { type: 'remoteLoaded', repoKey: '', url: null })
  assert.equal(failed.remoteUrl, null)
  assert.equal(failed.remoteRepoKey, '')
  const noPath = reduce(failed, { type: 'workspaceLocation', path: null })
  assert.equal(noPath.workspacePath, null)
})

test('TC-001 边界：workspaceReset 清空路径、远端地址与远端仓库键', () => {
  const loaded = run([
    { type: 'workspaceLocation', path: '/work/repo' },
    { type: 'remoteLoaded', repoKey: '', url: 'git@example.com:me/repo.git' }
  ])
  const reset = reduce(loaded, { type: 'workspaceReset' })
  assert.equal(reset.workspacePath, null, '路径随工作区重置清空')
  assert.equal(reset.remoteUrl, null, '远端地址随工作区重置清空')
  assert.equal(reset.remoteRepoKey, null, '远端仓库键随工作区重置清空')
})

// ---- DP-20261130-06 (REQ-013): window snapshots keep the view references inside the window ----

/** A loaded window whose refs highlight, expanded refs row, lane emphasis and selection are set. */
function viewStateWithWindow() {
  return run([
    {
      type: 'windowLoaded',
      blocks: [{ start: 0, raw: 200, commits: [{ sha: 'h1', parents: [] }] }],
      commits: [{ sha: 'h1', parents: [] }],
      hasMoreOlder: true,
      windowSeed: null
    },
    { type: 'selectRow', sha: 'h1' },
    { type: 'refHighlight', sha: 'h1', lane: 0 },
    { type: 'toggleRefsExpand', sha: 'h1' }
  ])
}

/** One non-reset window snapshot (append, prepend and the statistics re-fetch share this shape). */
function snapshotAction(blocks) {
  return {
    type: 'windowLoaded',
    blocks,
    commits: blocks[0].commits,
    hasMoreOlder: true,
    windowSeed: null
  }
}

test('TC-013-1 正常：追加一块后 refs 高亮、展开行、泳道强调与选中行保持不变', () => {
  const before = viewStateWithWindow()
  assert.equal(before.highlightSha, 'h1', '前置：高亮已设置')
  assert.equal(before.emphasizeLane, 0)
  assert.equal(before.expandedRefsSha, 'h1')
  assert.equal(before.selectedSha, 'h1')
  const appended = reduce(before, snapshotAction([...before.blocks, { start: 200, raw: 200, commits: [] }]))
  assert.equal(appended.blocks.length, 2, '前置：块已追加')
  assert.equal(appended.highlightSha, 'h1', 'refs 高亮保留')
  assert.equal(appended.emphasizeLane, 0, '泳道强调保留')
  assert.equal(appended.expandedRefsSha, 'h1', '展开行保留')
  assert.equal(appended.selectedSha, 'h1', '选中行保留')
})

test('TC-013-2 边界：前插与统计重拉（同一 windowLoaded 形状）同样保留三者', () => {
  const before = viewStateWithWindow()
  const prepended = reduce(before, snapshotAction([{ start: 0, raw: 200, commits: [] }, ...before.blocks]))
  assert.equal(prepended.highlightSha, 'h1')
  assert.equal(prepended.emphasizeLane, 0)
  assert.equal(prepended.expandedRefsSha, 'h1')
  const refetched = reduce(prepended, snapshotAction(prepended.blocks))
  assert.equal(refetched.highlightSha, 'h1')
  assert.equal(refetched.emphasizeLane, 0)
  assert.equal(refetched.expandedRefsSha, 'h1')
})

test('TC-013-3 异常：resetView 的首载清空临时高亮三者（锚点高亮改由 branchFilter 派生）', () => {
  const before = viewStateWithWindow()
  const reset = reduce(before, {
    ...snapshotAction([{ start: 0, raw: 200, commits: [] }]),
    resetView: true,
    highlightSha: 'anchor'
  })
  assert.equal(reset.highlightSha, null, '重置路径清空临时高亮，动作里的旧锚点字段被忽略')
  assert.equal(reset.expandedRefsSha, null, '展开行清空')
  assert.equal(reset.emphasizeLane, null, '泳道强调清空')
  assert.equal(reset.selectedSha, 'h1', '选中不在 reducer 内清除（由重置路径 selectRow/clearSelection 处理）')
  const plain = reduce(before, { ...snapshotAction(before.blocks), resetView: true })
  assert.equal(plain.highlightSha, null, '无锚点时同样清空')
})
