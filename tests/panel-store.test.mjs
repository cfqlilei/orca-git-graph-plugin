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

test('TC-008-1 正常：selectRow 更新 selectedSha，状态不再含高亮/泳道强调字段', () => {
  const selected = run([
    { type: 'repoLoaded', repoKey: '', branchList: [] },
    { type: 'windowLoaded', blocks: [], commits: [], hasMoreOlder: false, windowSeed: null },
    { type: 'selectRow', sha: 'abc' }
  ])
  assert.equal(selected.selectedSha, 'abc')
  assert.equal('highlightSha' in selected, false, '定位高亮状态已删除')
  assert.equal('emphasizeLane' in selected, false, '泳道强调状态已删除')
})

test('TC-008-1 附：shaPress 揭示全 SHA；WIP 行显示工作区变更文案', () => {
  const pressed = run([{ type: 'selectRow', sha: 'abc' }, { type: 'shaPress', sha: 'abc', wipSha: 'WIP', wipLabel: 'Working changes' }])
  assert.equal(pressed.revealedSha, 'abc')
  assert.equal(pressed.selectedSha, 'abc')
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
  assert.equal('highlightSha' in loaded, false, '状态里不再有一次性高亮')

  const expanded = reduce(loaded, { type: 'toggleRefsExpand', sha: 'h1' })
  const appended = reduce(expanded, {
    type: 'windowLoaded',
    blocks: [...loaded.blocks, { start: 200, raw: 200, commits: [] }],
    commits: loaded.commits,
    hasMoreOlder: false,
    windowSeed: { active: [{ sha: 'x', colorIndex: 0 }], nextColor: 1, laneCount: 1 }
  })
  assert.equal(appended.blocks.length, 2)
  assert.deepEqual(appended.windowSeed, { active: [{ sha: 'x', colorIndex: 0 }], nextColor: 1, laneCount: 1 })
  assert.equal(appended.hasMoreOlder, false)
  assert.equal(appended.expandedRefsSha, 'h1', '追加保留展开行')
  assert.equal('emphasizeLane' in appended, false, '泳道强调状态已删除')
})

test('TC-011 搜索仅保留输入文本，不保留旧开关', () => {
  const typed = run([{ type: 'searchInput', value: '[abc' }])
  assert.equal(typed.search, '[abc')
  for (const key of ['searchInvalid', 'searchError', 'caseSensitive', 'regexOn']) {
    assert.equal(key in typed, false)
  }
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
    { type: 'selectRow', sha: 'abc' }
  ])
  const switched = reduce(dirty, { type: 'repoSwitch', repoKey: 'sub' })
  assert.equal(switched.repoKey, 'sub')
  assert.equal(switched.selectedSha, null)
  assert.equal('highlightSha' in switched, false)
  assert.equal(switched.search, '')
  assert.equal(switched.files.status, 'idle')
})

test('TC-014-1 正常：branchSwitch 重置搜索/选中/高亮/下区，保留分支列表与布局', () => {
  const branchList = [
    { name: 'main', sha: 'h1', isHead: true },
    { name: 'feature', sha: 'f1', isHead: false }
  ]
  const dirty = run([
    { type: 'repoLoaded', repoKey: '', branchList },
    { type: 'setColWidth', colId: 'refs', width: 200 },
    { type: 'windowLoaded', blocks: [{ start: 0, raw: 200, branches: branchList, commits: [{ sha: 'h1', parents: [] }] }], commits: [{ sha: 'h1', parents: [] }], hasMoreOlder: false, windowSeed: null },
    { type: 'searchInput', value: 'abc' },
    { type: 'selectRow', sha: 'h1' },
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
  assert.equal(next.selectedSha, null, '旧选中清空（默认选中由控制器重新落位）')
  assert.equal('highlightSha' in next, false, '临时高亮状态已删除')
  assert.equal('emphasizeLane' in next, false, '泳道强调状态已删除')
  assert.equal(next.expandedRefsSha, null, '展开行清空')
  assert.equal(next.revealedSha, null, 'SHA 提示清空')
  assert.equal(next.files.status, 'idle', '下区文件清空')
  assert.equal(next.selectedFile, null)
  assert.equal(next.openError, null)
  assert.equal(next.collapsedDirs.size, 0)
  assert.deepEqual(next.branchList, branchList, '分支列表保留（下拉仍要展示）')
  assert.deepEqual(next.colWidths, { refs: 200 })
})

test('TC-008-2 附：持久化恢复（全部布局键；缺失或非法值走默认）', () => {
  assert.deepEqual(PERSIST_KEYS, [
    'layout.colWidths',
    'layout.upperCollapsed',
    'layout.lowerCollapsed',
    'layout.fileView',
    'layout.visibleColumns',
    'layout.columnOrder',
    'layout.regionSplit'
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
  assert.equal('widthPreset' in restored, false)
  assert.deepEqual(restored.colWidths, { refs: 200 })
  assert.equal(restored.upperCollapsed, true)
  assert.equal(restored.lowerCollapsed, true)
  assert.equal(restored.fileView, 'list')
  assert.equal('laneTier' in restored, false)
  assert.deepEqual(restored.visibleColumns, { author: true, datetime: true, sha: true, changes: true })
  // Missing and malformed values fall back to the defaults
  const defaults = restorePanelState({})
  assert.deepEqual(defaults.colWidths, {})
  assert.equal(defaults.upperCollapsed, false)
  assert.equal(defaults.lowerCollapsed, false)
  assert.equal(defaults.fileView, 'tree')
  assert.deepEqual(defaults.visibleColumns, { author: true, datetime: true, sha: true, changes: false }, '变更列默认隐藏')
  const malformed = restorePanelState({
    'layout.widthPreset': 'huge',
    'layout.fileView': 'grid',
    'layout.laneTier': 'x',
    'layout.visibleColumns': { changes: 'yes' }
  })
  assert.equal(malformed.fileView, 'tree')
  assert.deepEqual(malformed.visibleColumns, { author: true, datetime: true, sha: true, changes: false }, '非布尔值回落默认')
  for (const bad of [null, [], 'changes', 1, true]) {
    assert.deepEqual(restorePanelState({ 'layout.visibleColumns': bad }).visibleColumns, { author: true, datetime: true, sha: true, changes: false })
  }
})

test('TC-008-2 附：布局动作（列宽覆盖/折叠/文件视图）写回状态', () => {
  const layout = run([
    { type: 'setColWidth', colId: 'refs', width: 180 },
    { type: 'setColWidth', colId: 'refs', width: null },
    { type: 'setColWidth', colId: 'author', width: 120 },
    { type: 'toggleUpperCollapsed' },
    { type: 'toggleLowerCollapsed' },
    { type: 'setFileView', view: 'list' }
  ])
  assert.deepEqual(layout.colWidths, { author: 120 }, '覆盖 null 删除该列')
  assert.equal(layout.upperCollapsed, true)
  assert.equal(layout.lowerCollapsed, true)
  assert.equal(layout.fileView, 'list')
})

// ---- DP-20261130-03 (REQ-004 / REQ-007): change-column visibility and the SHA notice lifecycle ----

test('TC-004-1 正常：变更列默认隐藏，toggleColumn 翻转并保持布尔结构', () => {
  const initial = initialPanelState()
  assert.deepEqual(initial.visibleColumns, { author: true, datetime: true, sha: true, changes: false }, '默认隐藏变更列')
  const shown = reduce(initial, { type: 'toggleColumn', column: 'changes' })
  assert.deepEqual(shown.visibleColumns, { author: true, datetime: true, sha: true, changes: true })
  const hidden = reduce(shown, { type: 'toggleColumn', column: 'changes' })
  assert.deepEqual(hidden.visibleColumns, { author: true, datetime: true, sha: true, changes: false })
  // A restored layout seeds the reducer's starting point
  assert.deepEqual(initialPanelState({ visibleColumns: shown.visibleColumns }).visibleColumns, { author: true, datetime: true, sha: true, changes: true })
})

test('TC-004-3 异常：未知列 id 的 toggleColumn 被忽略（返回原对象）', () => {
  const state = initialPanelState()
  assert.equal(reduce(state, { type: 'toggleColumn', column: 'message' }), state)
  assert.equal(reduce(state, { type: 'toggleColumn' }), state)
  assert.deepEqual(state.visibleColumns, { author: true, datetime: true, sha: true, changes: false })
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
    { type: 'repoSwitch', repoKey: '' },
    { type: 'repoLoaded', repoKey: '', branchList: [{ name: 'main', sha: 'h1', isHead: true }] },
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
      windowSeed: { active: [{ sha: 'gone', colorIndex: 0 }], nextColor: 1, laneCount: 1 }
    },
    { type: 'wipLoaded', wip: { files: [{ path: 'w.txt', staged: null, unstaged: 'M', untracked: false }], summary: { add: 0, mod: 1, del: 0 } } },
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
  assert.equal(reset.branchFilter, 'HEAD')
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
  assert.equal('highlightSha' in reset, false, '已删除的高亮字段不再出现')
  assert.equal('emphasizeLane' in reset, false, '已删除的泳道强调字段不再出现')
  assert.equal(reset.expandedRefsSha, null)
  assert.equal(reset.revealedSha, null)
  assert.equal(reset.files.status, 'idle')
  assert.deepEqual(reset.files.files, [])
  assert.equal(reset.selectedFile, null)
  assert.equal(reset.openError, null)
  assert.equal(reset.collapsedDirs.size, 0)
  assert.equal(reset.folderWorkspace, false)
})

test('TC-008 仅定位窗口触发滚入，重选和翻页取消信号', () => {
  const load = { type: 'windowLoaded', blocks: [], commits: [], resetView: true, revealSha: 'b' }
  const selected = run([load, { type: 'selectRow', sha: 'b' }])
  assert.deepEqual(selected.mainlineReveal, { sha: 'b' })
  assert.notEqual(reduce(selected, load).mainlineReveal, selected.mainlineReveal)
  for (const action of [{ type: 'selectRow', sha: 'WIP' }, { type: 'windowLoaded', blocks: [], commits: [] },
    { type: 'branchSwitch', branch: 'feature' }, { type: 'workspaceReset' }, { type: 'clearSelection' }]) {
    assert.equal(reduce(selected, action).mainlineReveal, null)
  }
})

test('TC-204-2 切换工作区恢复当前分支', () => {
  const all = reduce(dirtySession(), { type: 'branchSwitch', branch: 'all' })
  assert.equal(all.branchFilter, 'all')
  assert.equal(reduce(all, { type: 'workspaceReset' }).branchFilter, 'HEAD')
})

test('TC-204-3 异常：新工作区为空仓时重置后选择与下区保持空闲', () => {
  const empty = run([
    { type: 'workspace', workspaceId: 'ws-2' },
    { type: 'repoSwitch', repoKey: 'sub' },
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
const LAYOUT_KEYS = ['colWidths', 'upperCollapsed', 'lowerCollapsed', 'fileView', 'visibleColumns', 'columnOrder']

/** A loaded workspace on top of non-default layout values. */
function laidOutSession() {
  return run([
    { type: 'setColWidth', colId: 'refs', width: 200 },
    { type: 'toggleUpperCollapsed' },
    { type: 'toggleLowerCollapsed' },
    { type: 'setFileView', view: 'list' },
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

test('TC-205-2 边界：主题偏好不随切换重置', () => {
  // The in-panel diff (and its mode) is gone (E-001 / D-003), so theme is the user setting left.
  const base = run([
    { type: 'setTheme', theme: 'light' },
    { type: 'workspace', workspaceId: 'ws-1' }
  ])
  const reset = reduce(base, { type: 'workspaceReset' })
  assert.equal(reset.workspaceId, null, '前置：重置已生效')
  assert.equal(reset.theme, 'light')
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

/** A loaded window whose expanded refs row and selection are set. */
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

test('TC-013-1 正常：追加一块后展开行与选中行保持不变', () => {
  const before = viewStateWithWindow()
  assert.equal(before.expandedRefsSha, 'h1')
  assert.equal(before.selectedSha, 'h1')
  const appended = reduce(before, snapshotAction([...before.blocks, { start: 200, raw: 200, commits: [] }]))
  assert.equal(appended.blocks.length, 2, '前置：块已追加')
  assert.equal(appended.expandedRefsSha, 'h1', '展开行保留')
  assert.equal(appended.selectedSha, 'h1', '选中行保留')
  assert.equal('highlightSha' in appended, false)
  assert.equal('emphasizeLane' in appended, false)
})

test('TC-013-2 边界：前插与统计重拉（同一 windowLoaded 形状）同样保留', () => {
  const before = viewStateWithWindow()
  const prepended = reduce(before, snapshotAction([{ start: 0, raw: 200, commits: [] }, ...before.blocks]))
  assert.equal(prepended.expandedRefsSha, 'h1')
  const refetched = reduce(prepended, snapshotAction(prepended.blocks))
  assert.equal(refetched.expandedRefsSha, 'h1')
  assert.equal(refetched.selectedSha, 'h1')
})

test('TC-013-3 异常：resetView 的首载清空展开行，动作里的旧锚点字段被忽略', () => {
  const before = viewStateWithWindow()
  const reset = reduce(before, {
    ...snapshotAction([{ start: 0, raw: 200, commits: [] }]),
    resetView: true,
    highlightSha: 'anchor'
  })
  assert.equal(reset.expandedRefsSha, null, '展开行清空')
  assert.equal('highlightSha' in reset, false, '旧锚点字段不写回状态')
  assert.equal(reset.selectedSha, 'h1', '选中不在 reducer 内清除（由重置路径 selectRow/clearSelection 处理）')
})

// ---- DP-20261201-04 (REQ-001): the worktree press state is gone with its entry point ----

test('TC-007 存储-1 正常：初始状态与行选中结果不含 highlightSha/emphasizeLane', () => {
  const state = initialPanelState()
  assert.equal('highlightSha' in state, false)
  assert.equal('emphasizeLane' in state, false)
  const selected = reduce(state, { type: 'selectRow', sha: 'abc' })
  assert.equal('highlightSha' in selected, false)
  assert.equal('emphasizeLane' in selected, false)
})

test('TC-007 存储-2 边界：窗口追加/前插不产生泳道强调', () => {
  const before = viewStateWithWindow()
  const appended = reduce(before, snapshotAction([...before.blocks, { start: 200, raw: 200, commits: [] }]))
  const prepended = reduce(before, snapshotAction([{ start: 0, raw: 200, commits: [] }, ...before.blocks]))
  for (const state of [appended, prepended]) {
    assert.equal('emphasizeLane' in state, false)
    assert.equal('highlightSha' in state, false)
  }
})

test('TC-007 存储-3 异常：已删除的 refHighlight 动作走默认分支返回原状态', () => {
  const state = initialPanelState()
  assert.equal(reduce(state, { type: 'refHighlight', sha: 'abc', lane: 1 }), state)
})

// ---- DP-20261201-11 (REQ-016): action busy flag and the transient action notice ----

test('TC-003-1 正常：actionStart 置忙碌，actionDone 结束并落地提示', () => {
  const idle = initialPanelState()
  assert.equal(idle.actionBusy, false)
  assert.equal(idle.actionNotice, null)
  const busy = reduce(idle, { type: 'actionStart' })
  assert.equal(busy.actionBusy, true)
  const notice = { tone: 'accent', text: 'Fetched.' }
  const done = reduce(busy, { type: 'actionDone', notice })
  assert.equal(done.actionBusy, false)
  assert.deepEqual(done.actionNotice, notice)
})

test('TC-003-2 边界：已忙碌再次 actionStart 返回原对象；无提示时 dismiss 返回原对象', () => {
  const busy = reduce(initialPanelState(), { type: 'actionStart' })
  assert.equal(reduce(busy, { type: 'actionStart' }), busy, '重复 actionStart 不产生新对象')
  const idle = initialPanelState()
  assert.equal(reduce(idle, { type: 'dismissActionNotice' }), idle, '无提示时关闭不改变状态')
})

test('TC-003-3 异常：actionNotice 只替换提示不清忙碌，dismiss 清空提示', () => {
  const busy = reduce(initialPanelState(), { type: 'actionStart' })
  const noted = reduce(busy, { type: 'actionNotice', notice: { tone: 'danger', text: 'boom' } })
  assert.equal(noted.actionBusy, true, '提示不改变忙碌位')
  assert.deepEqual(noted.actionNotice, { tone: 'danger', text: 'boom' })
  const dismissed = reduce(noted, { type: 'dismissActionNotice' })
  assert.equal(dismissed.actionNotice, null)
  assert.equal(dismissed.actionBusy, true)
})

test('TC-003-3 异常：workspaceReset 清空忙碌与提示', () => {
  const busy = run([
    { type: 'actionStart' },
    { type: 'actionNotice', notice: { tone: 'accent', text: 'Fetching…' } }
  ])
  const reset = reduce(busy, { type: 'workspaceReset' })
  assert.equal(reset.actionBusy, false)
  assert.equal(reset.actionNotice, null)
})

test('TC-001-4 边界：写能力默认关闭，capabilities 按其结果打开或关闭', () => {
  assert.equal(initialPanelState().writeSupported, false, '探测前默认不可写（fail-closed）')
  assert.equal(initialPanelState().stageSupported, false, '探测前默认不可暂存（fail-closed）')
  assert.equal(initialPanelState().commitSupported, false, '探测前默认不可提交（fail-closed）')
  assert.equal(reduce(initialPanelState(), { type: 'capabilities', write: true }).writeSupported, true)
  assert.equal(
    reduce(initialPanelState(), { type: 'capabilities', write: true, stage: true }).stageSupported,
    true
  )
  assert.equal(
    reduce(initialPanelState(), { type: 'capabilities', write: true, stage: true, commit: true }).commitSupported,
    true
  )
  assert.equal(
    reduce(run([{ type: 'capabilities', write: true, stage: true, commit: true }]), { type: 'capabilities', write: false })
      .stageSupported,
    false,
    '一次新探测同时更新各项能力'
  )
  assert.equal(
    reduce(run([{ type: 'capabilities', write: true, stage: true, commit: true }]), { type: 'capabilities', write: false })
      .commitSupported,
    false,
    '一次新探测同时更新提交能力'
  )
  // A workspace switch keeps it: the host's surface does not change with the workspace.
  assert.equal(
    reduce(run([{ type: 'capabilities', write: true }]), { type: 'workspaceReset' }).writeSupported,
    true
  )
  assert.equal(
    reduce(run([{ type: 'capabilities', write: true, stage: true }]), { type: 'workspaceReset' }).stageSupported,
    true
  )
  assert.equal(
    reduce(run([{ type: 'capabilities', write: true, stage: true, commit: true }]), { type: 'workspaceReset' })
      .commitSupported,
    true
  )
})

// ---- DP-20261209-02 (REQ-002/REQ-003): lower-region share, its storage key and restore validation ----

test('TC-002-1 正常：setRegionSplit 写入比例，持久化键表包含 layout.regionSplit', () => {
  assert.equal(PERSIST_KEYS.includes('layout.regionSplit'), true, '新比例必须纳入持久化键表')
  const split = reduce(initialPanelState(), { type: 'setRegionSplit', share: 0.4 })
  assert.equal(split.regionShare, 0.4)
  // The action clamps like the storage restore does (one shared validator, one value rule).
  assert.equal(reduce(split, { type: 'setRegionSplit', share: 0.95 }).regionShare, 0.9)
})

test('TC-002-2 边界：恢复值越界钳到边界，类型不符回退默认', () => {
  assert.equal(initialPanelState().regionShare, 0.25, '默认值保持旧的 3:1 外观')
  assert.equal(restorePanelState({ 'layout.regionSplit': 0.05 }).regionShare, 0.1)
  assert.equal(restorePanelState({ 'layout.regionSplit': 0.95 }).regionShare, 0.9)
  assert.equal(restorePanelState({ 'layout.regionSplit': '0.4' }).regionShare, 0.25, '字符串不参与布局判断')
  assert.equal(restorePanelState({}).regionShare, 0.25)
  assert.equal(initialPanelState(restorePanelState({ 'layout.regionSplit': 0.6 })).regionShare, 0.6)
})

test('TC-002-3 异常：setRegionSplit(NaN) 回退默认值，不把非法值写进状态', () => {
  const before = reduce(initialPanelState(), { type: 'setRegionSplit', share: 0.4 })
  const after = reduce(before, { type: 'setRegionSplit', share: Number.NaN })
  assert.equal(after.regionShare, 0.25)
  assert.equal(Number.isFinite(after.regionShare), true, '状态里永远是可用的有限数')
})

test('TC-010 switching repositories clears upstream color state', () => {
  assert.equal(initialPanelState().upstreamSha, null)
  const loaded = run([{ type: 'repoLoaded', repoKey: '', branchList: [], upstreamSha: 'r' }])
  assert.equal(loaded.upstreamSha, 'r')
  assert.equal(reduce(loaded, { type: 'repoSwitch', repoKey: 'other' }).upstreamSha, null)
})

test('提交列排序支持首尾互换方向，固定列和非法目标不参与', () => {
  const state = initialPanelState()
  const order = ['message', 'author', 'datetime', 'sha', 'changes']
  assert.deepEqual(state.columnOrder, order)
  const next = reduce(state, { type: 'moveColumn', from: 'changes', to: 'message' })
  assert.deepEqual(next.columnOrder, ['changes', 'message', 'author', 'datetime', 'sha'])
  assert.deepEqual(state.columnOrder, order)
  assert.deepEqual(reduce(next, { type: 'moveColumn', from: 'changes', to: 'sha' }).columnOrder, order)
  for (const id of ['graph', 'refs', 'unknown', 'message']) {
    assert.equal(reduce(state, { type: 'moveColumn', from: id, to: 'message' }), state)
    assert.equal(reduce(state, { type: 'moveColumn', from: 'message', to: id }), state)
    assert.equal(reduce(state, { type: 'toggleColumn', column: id }), state)
  }
})

test('恢复拒绝重复、缺项或混入固定列的顺序，显隐逐项验证', () => {
  const order = ['message', 'author', 'datetime', 'sha', 'changes']
  for (const bad of [null, 3, {}, [], order.slice(1), [...order, 'graph'], ['graph', ...order.slice(1)], ['sha', ...order.slice(1)]]) {
    assert.deepEqual(restorePanelState({ 'layout.columnOrder': bad }).columnOrder, order)
  }
  const restored = restorePanelState({
    'layout.visibleColumns': { message: false, author: false, datetime: 0, sha: false, changes: true }
  })
  assert.deepEqual(restored.visibleColumns, { author: false, datetime: true, sha: false, changes: true })
})
