// TC-101 bilingual dictionaries and locale fallback (REQ-102): EN default pack + ZH complete
// pack, key-set equivalence gate, zh* prefix matching, unknown-locale fallback to EN.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { repoOptionLabel, rowsShownLine, statLine, stringsFor, versionTitle } from '../src/i18n.mjs'

/** Whether a string contains a Chinese character. */
function hasChinese(value) {
  return /[一-鿿]/.test(value)
}

/** Technical tokens that legitimately carry no Chinese in the ZH pack. */
const ZH_WHITELIST = new Set(['Aa', '.*', 'WIP', 'HEAD', '↑', '↓', 'SHA', '，'])

/** Key set of a namespace as a comparable sorted string. */
function keyList(dict) {
  return Object.keys(dict).sort().join(',')
}

/** The ui key set of both packs (one shared shape after the html-carrier cleanup). */
const UI_KEYS = [
  'actionCreateDone',
  'actionFailedPrefix',
  'actionFetchDone',
  'actionFetching',
  'actionPathLimit',
  'actionPullDone',
  'actionPulling',
  'actionSwitchDone',
  'allLoaded',
  'botUnbound',
  'branchCurrent',
  'branchSelectLabel',
  'changesStagedTitle',
  'changesTitleGap',
  'changesUnstagedTitle',
  'chooseTarget',
  'colFitLabel',
  'collapseRemoteLabel',
  'columnsMenuTitle',
  'commitBoxLabel',
  'commitBoxPlaceholder',
  'commitButton',
  'commitDone',
  'commitFailedPrefix',
  'commitNothingBody',
  'commitNothingTitle',
  'copiedLabel',
  'copyFailed',
  'copyPathLabel',
  'copyRemoteLabel',
  'dialogBranchPlaceholder',
  'dialogCancel',
  'dialogConfirm',
  'dialogCreateTitle',
  'dialogNameLeadingDash',
  'dialogNameRequired',
  'dialogSwitchTitle',
  'discardBodyTracked',
  'discardBodyUntracked',
  'discardFile',
  'discardTitle',
  'dismiss',
  'emptyCommitsDesc',
  'emptyCommitsTitle',
  'expandRemoteLabel',
  'fetchButton',
  'fetchRepositoryUnsupported',
  'fileBinary',
  'fileMenuCopyPath',
  'fileMenuDelete',
  'fileMenuDiscard',
  'fileMenuLabel',
  'fileMenuOpenChanges',
  'fileMenuStage',
  'fileMenuUnstage',
  'fileViewLabel',
  'fileViewList',
  'fileViewTree',
  'filesChangedUnit',
  'filesLoadFailed',
  'generateFailedPrefix',
  'generateMessage',
  'generatingMessage',
  'historyCursorInvalid',
  'hostTooOldDesc',
  'hostTooOldTitle',
  'hostUnavailableDesc',
  'hostUnavailableTitle',
  'loading',
  'lowerCollapseLabel',
  'lowerExpandLabel',
  'lowerRegionTitle',
  'mainTarget',
  'mainTargetLabel',
  'mainlineMissing',
  'noContext',
  'noFilesDesc',
  'noReposDesc',
  'noReposTitle',
  'noSearchResultDesc',
  'noSearchResultTitle',
  'notGitDesc',
  'notGitTitle',
  'openDiffFailed',
  'optionNoMatch',
  'optionSearchPlaceholder',
  'panelTitle',
  'prefReadFailed',
  'prefSaveWarningTitle',
  'previewClose',
  'previewEmpty',
  'previewTruncated',
  'projectLabel',
  'readFailedTitle',
  'refreshLabel',
  'refsHeadLabel',
  'refsMoreLabel',
  'refsPushedLabel',
  'refsWorktreeLabel',
  'repoSelectLabel',
  'resizeHandle',
  'resizeRegions',
  'retry',
  'rootRepoLabel',
  'rowMenuCopyBranch',
  'rowMenuCopyPath',
  'rowMenuCopyRemote',
  'rowMenuCopySha',
  'rowMenuCopyTag',
  'rowMenuCreateBranch',
  'rowMenuFetch',
  'rowMenuLabel',
  'rowMenuPull',
  'rowMenuSwitchBranch',
  'rowMenuSwitchTo',
  'searchLabel',
  'searchPlaceholder',
  'selectedCommitLabel',
  'shaRevealLabel',
  'showChangesColumn',
  'stageAll',
  'stageFile',
  'switchConfirmBody',
  'switchDirtyWarning',
  'switchWarningTitle',
  'targetInvalid',
  'targetLabel',
  'unstageAll',
  'unstageFile',
  'upperCollapseLabel',
  'upperExpandLabel',
  'upperRegionTitle',
  'wipBadge',
  'wipRowMessage',
  'writeUnsupported'
].join(',')

test('TC-101-1 zh* locales resolve the ZH pack; en/undefined resolve the EN default', () => {
  const zhCn = stringsFor('zh-CN')
  const zh = stringsFor('zh')
  assert.equal(zhCn.ui.panelTitle, 'Git 分支图', 'zh-CN should return Chinese strings')
  assert.equal(zh.ui.panelTitle, 'Git 分支图', 'zh should return Chinese strings')
  assert.equal(stringsFor('en-US').ui.panelTitle, 'Git Graph', 'en-US should return English strings')
  assert.equal(stringsFor(undefined).ui.panelTitle, 'Git Graph', 'undefined locale falls back to EN')
  assert.equal(stringsFor('en').columns.message, 'Message', 'EN column headers in English')
  assert.equal(zhCn.columns.message, '提交信息', 'ZH column headers in Chinese')
})

test('TC-101-1 both packs are complete: no empty values, ZH carries Chinese, EN carries none', () => {
  for (const locale of ['en', 'zh-CN']) {
    const pack = stringsFor(locale)
    for (const [key, value] of Object.entries(pack.ui)) {
      assert.equal(typeof value, 'string', `ui.${key} should be a string`)
      assert.notEqual(value.trim(), '', `ui.${key} should not be empty`)
    }
    for (const [key, value] of Object.entries(pack.columns)) {
      assert.equal(typeof value, 'string', `columns.${key} should be a string`)
      assert.notEqual(value.trim(), '', `columns.${key} should not be empty`)
    }
  }
  const zh = stringsFor('zh-CN')
  const zhOffenders = Object.entries(zh.ui)
    .filter(([key, value]) => !hasChinese(value) && !ZH_WHITELIST.has(value))
    .map(([key]) => key)
  assert.deepEqual(zhOffenders, [], `ZH ui values should be Chinese (offenders: ${zhOffenders.join(', ')})`)
  const enOffenders = Object.entries(stringsFor('en').ui)
    .filter(([, value]) => hasChinese(value))
    .map(([key]) => key)
  assert.deepEqual(enOffenders, [], `EN ui values should carry no Chinese (offenders: ${enOffenders.join(', ')})`)
})

test('TC-101-1 key-set equivalence: both packs share one ui key set', () => {
  const en = stringsFor('en')
  const zh = stringsFor('zh-CN')
  assert.equal(keyList(en.ui), UI_KEYS, 'EN ui key set should equal the shared key set')
  assert.equal(keyList(zh.ui), UI_KEYS, 'ZH ui key set should equal the shared key set')
  assert.equal(keyList(en.columns), 'author,changes,datetime,graph,message,refs,sha', 'EN columns key set')
  assert.equal(keyList(zh.columns), 'author,changes,datetime,graph,message,refs,sha', 'ZH columns key set')
})

test('TC-101-2 fallback: unknown/empty locales and case/separator variants stay stable', () => {
  assert.equal(stringsFor('fr').ui.panelTitle, 'Git Graph', 'fr falls back to EN')
  assert.equal(stringsFor('').ui.panelTitle, 'Git Graph', 'empty locale falls back to EN')
  assert.equal(stringsFor('ZH_HANT').ui.panelTitle, 'Git 分支图', 'uppercase zh variant still matches')
  assert.equal(stringsFor('zh_TW').ui.panelTitle, 'Git 分支图', 'underscore zh variant still matches')
  assert.equal(stringsFor('en_GB').ui.panelTitle, 'Git Graph', 'en_GB resolves EN')
})

test('TC-101-2 assembly functions take the locale first and fall back to EN', () => {
  const items = [{ status: 'A', count: 1 }, { status: 'M', count: 1 }, { status: 'D', count: 1 }]
  const zh = { prefix: '3 个文件变更　', items, title: '3 个文件变更　A 1 M 1 D 1' }
  const en = { prefix: '3 files changed, ', items, title: '3 files changed, A 1 M 1 D 1' }
  assert.deepEqual(statLine('zh-CN', 3, 1, 1, 1), zh, 'ZH stat line format')
  assert.deepEqual(statLine('en', 3, 1, 1, 1), en, 'EN stat line format')
  assert.deepEqual(statLine('fr', 3, 1, 1, 1), en, 'unknown locale uses EN format')
  assert.deepEqual(statLine(undefined, 3, 1, 1, 1), en, 'undefined locale uses EN format')
  assert.equal(rowsShownLine('zh-CN', 10, 20), '已展示前 10 行（共 20 行）', 'ZH rows-shown format')
  assert.equal(rowsShownLine('en', 10, 20), 'Showing first 10 of 20 rows', 'EN rows-shown format')
  assert.equal(rowsShownLine('fr', 10, 20), 'Showing first 10 of 20 rows', 'unknown locale uses EN format')
})

test('TC-101-2 statLine retains each zero count and its status for independent styling', () => {
  assert.deepEqual(statLine('zh-CN', 1, 0, 1, 0), {
    prefix: '1 个文件变更　',
    items: [{ status: 'A', count: 0 }, { status: 'M', count: 1 }, { status: 'D', count: 0 }],
    title: '1 个文件变更　A 0 M 1 D 0'
  })
  assert.deepEqual(statLine('en', 5, 3, 0, 2), {
    prefix: '5 files changed, ',
    items: [{ status: 'A', count: 3 }, { status: 'M', count: 0 }, { status: 'D', count: 2 }],
    title: '5 files changed, A 3 M 0 D 2'
  })
})

test('TC-101-2 repo option label wraps the relative path per locale', () => {
  assert.equal(stringsFor('en').ui.rootRepoLabel, 'Root')
  assert.equal(stringsFor('zh-CN').ui.rootRepoLabel, '根仓')
  assert.equal(repoOptionLabel('zh-CN', 'repo（根仓）', 'src/sub'), 'repo（根仓）（src/sub）')
  assert.equal(repoOptionLabel('zh-CN', 'repo', ''), 'repo', 'ZH root repo name')
  assert.equal(repoOptionLabel('zh-CN', 'repo', 'sub'), 'repo（sub）', 'ZH nested repo uses fullwidth parens')
  assert.equal(repoOptionLabel('en', 'repo', ''), 'repo', 'EN root repo name')
  assert.equal(repoOptionLabel('en', 'repo', 'sub'), 'repo (sub)', 'EN nested repo uses halfwidth parens')
  assert.equal(repoOptionLabel('fr', 'repo', 'sub'), 'repo (sub)', 'unknown locale uses EN wrapping')
})

// ---- DP-20261130-03 (REQ-003 / REQ-004 / REQ-007 / REQ-008): header menu, SHA notice and the
// changes-row tooltip words ----

test('TC-008-1 正常：新增文案在 en/zh 两包就位且值互不相同', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.equal(en.columnsMenuTitle, 'Columns')
  assert.equal(zh.columnsMenuTitle, '列')
  assert.equal(en.showChangesColumn, 'Show changes column')
  assert.equal(zh.showChangesColumn, '显示变更列')
  assert.equal(en.dismiss, 'Dismiss')
  assert.equal(zh.dismiss, '关闭')
  assert.equal(en.changesTitleGap, ', ')
  assert.equal(zh.changesTitleGap, '，')
  assert.equal(en.filesChangedUnit, 'files changed', '变更 tooltip 复用既有计量单位')
  assert.equal(zh.filesChangedUnit, '个文件变更')
})

test('TC-101-3 key-set gate: unequal packs fail the equivalence assertion (no silent missing key)', () => {
  const en = stringsFor('en')
  const broken = stringsFor('zh-CN')
  const mutilated = { ...broken, ui: { ...broken.ui } }
  delete mutilated.ui.retry
  // The gate the production packs must pass: identical sorted key lists per namespace.
  assert.notEqual(keyList(mutilated.ui), keyList(en.ui), 'a pack with a deleted key must not pass the gate')
  assert.equal(keyList(broken.ui), keyList(en.ui), 'the real packs must pass the gate')
})

// ---- DP-20261130-05 (REQ-005): the folder-workspace empty state copy ----

test('TC-209-1 正常：文件夹空态文案在 en/zh 两包就位且值互不相同', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.equal(en.notGitTitle, 'Not a Git workspace')
  assert.equal(zh.notGitTitle, '不是 Git 工作区')
  assert.equal(typeof en.notGitDesc, 'string')
  assert.equal(en.notGitDesc.trim() === '', false)
  assert.match(zh.notGitDesc, /[一-鿿]/, 'ZH 描述须为中文')
  assert.notEqual(en.notGitDesc, zh.notGitDesc)
})

test('TC-209-2 边界：两包 ui 键集完全一致（UI_KEYS 已同步）', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  assert.equal('notGitTitle' in en, true)
  assert.equal('notGitDesc' in zh, true)
})

// ---- DP-20261130-06 (REQ-005): the scrolling window's footer copy replaces the paging buttons ----

test('TC-005-3 异常：i18n 键表删除翻页文案并新增已加载全部', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.equal('loadOlder' in en, false, '翻页按钮文案已删除')
  assert.equal('loadNewer' in en, false, '翻页按钮文案已删除')
  assert.equal('loadOlder' in zh, false)
  assert.equal('loadNewer' in zh, false)
  assert.equal(en.allLoaded, 'Loaded all')
  assert.equal(zh.allLoaded, '已加载全部')
})

// ---- DP-20261201-03 (REQ-003): the searchable picker copy in both packs ----

test('TC-015-4 正常：可搜索下拉的占位与无匹配文案在 en/zh 两包就位', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.equal(en.optionSearchPlaceholder, 'Search…')
  assert.equal(zh.optionSearchPlaceholder, '搜索…')
  assert.equal(en.optionNoMatch, 'No matches')
  assert.equal(zh.optionNoMatch, '无匹配项')
  assert.notEqual(en.optionNoMatch, zh.optionNoMatch)
})

// ---- DP-20261201-05 (REQ-010): the branch badge status icon tooltips ----

test('TC-006-1 正常：分支状态图标文案在 en/zh 两包就位，未知 locale 回落 EN', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.equal(en.refsPushedLabel, 'Pushed to remote')
  assert.equal(zh.refsPushedLabel, '已推送到远端')
  assert.equal(en.refsHeadLabel, 'Current branch')
  assert.equal(zh.refsHeadLabel, '当前分支')
  assert.equal(en.refsWorktreeLabel, 'Worktree')
  assert.equal(zh.refsWorktreeLabel, '工作树')
  assert.equal(stringsFor('fr').ui.refsPushedLabel, 'Pushed to remote')
})

// ---- DP-20261201-11 (REQ-012): row menu, name dialog, action lines and the fetch button copy ----

/** Placeholder tokens of one template string, sorted for comparison. */
function placeholdersOf(value) {
  return (value.match(/\{[a-z]+\}/g) ?? []).sort().join(',')
}

test('TC-010-1 正常：行菜单文案在 en/zh 两包就位且互不相同', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  const pairs = [
    ['rowMenuFetch', 'Fetch', '获取'],
    ['rowMenuPull', 'Pull', '拉取'],
    ['rowMenuCreateBranch', 'Create branch…', '创建分支…'],
    ['rowMenuSwitchBranch', 'Switch branch…', '切换分支…'],
    ['rowMenuCopyBranch', 'Copy branch name', '复制分支名称'],
    ['rowMenuCopyTag', 'Copy tag name', '复制 tag 名称'],
    ['rowMenuCopySha', 'Copy SHA', '复制 SHA'],
    ['rowMenuCopyRemote', 'Copy Git URL', '复制 git 地址'],
    ['rowMenuCopyPath', 'Copy workspace path', '复制工作区路径']
  ]
  for (const [key, enValue, zhValue] of pairs) {
    assert.equal(en[key], enValue, `en.${key}`)
    assert.equal(zh[key], zhValue, `zh.${key}`)
    assert.notEqual(en[key], zh[key], `${key} 两包值应不同`)
  }
})

test('TC-010-1 正常：名称弹窗、动作提示与 fetch 按钮文案在 en/zh 两包就位', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  const pairs = [
    ['dialogCreateTitle', 'Create branch at {sha}', '基于 {sha} 创建分支'],
    ['dialogSwitchTitle', 'Switch branch', '切换分支'],
    ['dialogBranchPlaceholder', 'Branch name', '分支名称'],
    ['dialogConfirm', 'Confirm', '确定'],
    ['dialogCancel', 'Cancel', '取消'],
    ['dialogNameRequired', 'Enter a branch name.', '请输入分支名称。'],
    ['dialogNameLeadingDash', 'A branch name cannot start with "-".', '分支名称不能以 "-" 开头。'],
    ['actionFetching', 'Fetching…', '正在获取…'],
    ['actionPulling', 'Pulling…', '正在拉取…'],
    ['actionFetchDone', 'Fetched.', '已获取。'],
    ['actionPullDone', 'Pulled.', '已拉取。'],
    ['actionCreateDone', 'Branch {name} created.', '已创建分支 {name}。'],
    ['actionSwitchDone', 'Switched to {name}.', '已切换到 {name}。'],
    ['actionFailedPrefix', 'Action failed: ', '操作失败：'],
    ['fetchButton', 'Fetch', '获取（Fetch）'],
    ['fetchRepositoryUnsupported', 'Update Orca to fetch nested repositories.', '请升级 Orca 以获取子仓库。'],
    [
      'writeUnsupported',
      'This Orca build has no Git write actions; update Orca to fetch here.',
      '当前 Orca 构建不支持 Git 写操作，升级 Orca 后可使用获取。'
    ]
  ]
  for (const [key, enValue, zhValue] of pairs) {
    assert.equal(en[key], enValue, `en.${key}`)
    assert.equal(zh[key], zhValue, `zh.${key}`)
  }
})

test('TC-010-2 边界：stringsFor 按 locale 返回对应动作文案', () => {
  assert.equal(stringsFor('zh-CN').ui.rowMenuFetch, '获取')
  assert.equal(stringsFor('en').ui.rowMenuFetch, 'Fetch')
  assert.equal(stringsFor('fr').ui.rowMenuFetch, 'Fetch', '未知 locale 回落 EN')
})

test('TC-010-3 异常：占位符 {sha}、{name} 在两包中一致', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  for (const key of ['dialogCreateTitle', 'actionCreateDone', 'actionSwitchDone']) {
    assert.equal(placeholdersOf(zh[key]), placeholdersOf(en[key]), `${key} 占位符两包必须一致`)
  }
  assert.equal(placeholdersOf(en.dialogCreateTitle), '{sha}')
  assert.equal(placeholdersOf(en.actionCreateDone), '{name}')
  assert.equal(placeholdersOf(en.actionSwitchDone), '{name}')
})

// ---- DP-20261208-01 (REQ-014): the WIP staging copy in both packs ----

test('TC-014-1 正常：分组、文件动作、撤回确认与文件菜单文案在 en/zh 两包就位', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  const pairs = [
    ['changesStagedTitle', 'Staged changes', '暂存的更改'],
    ['changesUnstagedTitle', 'Changes', '更改'],
    ['stageFile', 'Stage file', '暂存文件'],
    ['unstageFile', 'Unstage file', '取消暂存'],
    ['discardFile', 'Discard changes', '撤回更改'],
    ['stageAll', 'Stage all changes', '暂存全部更改'],
    ['unstageAll', 'Unstage all changes', '取消全部暂存'],
    ['discardTitle', 'Discard changes?', '确认撤回更改？'],
    ['fileMenuOpenChanges', 'Open changes', '打开更改'],
    ['fileMenuStage', 'Stage file', '暂存文件'],
    ['fileMenuUnstage', 'Unstage file', '取消暂存'],
    ['fileMenuDiscard', 'Discard changes', '撤回更改'],
    ['fileMenuCopyPath', 'Copy relative path', '复制相对路径'],
    ['fileMenuDelete', 'Delete file', '删除文件'],
    ['fileMenuLabel', 'File actions', '文件操作']
  ]
  for (const [key, enValue, zhValue] of pairs) {
    assert.equal(en[key], enValue, `en.${key}`)
    assert.equal(zh[key], zhValue, `zh.${key}`)
  }
})

test('TC-014-1 正常：撤回确认正文区分已跟踪恢复与未跟踪删除', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.match(en.discardBodyTracked, /restored/)
  assert.match(zh.discardBodyTracked, /恢复/)
  assert.match(en.discardBodyUntracked, /deleted/)
  assert.match(zh.discardBodyUntracked, /删除/)
  assert.notEqual(en.discardBodyTracked, en.discardBodyUntracked)
})

test('TC-014-3 异常：未知 locale 回落 EN，新增占位符两包一致', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.equal(stringsFor('fr').ui.changesStagedTitle, 'Staged changes')
  assert.equal(stringsFor('fr').ui.fileMenuDelete, 'Delete file')
  assert.equal(placeholdersOf(zh.actionPathLimit), placeholdersOf(en.actionPathLimit))
  assert.equal(placeholdersOf(en.actionPathLimit), '{max}')
})

// ---- DP-20261208-02 (REQ-023): the commit-box copy in both packs ----

test('TC-024-1 正常：提交框新增键在 en/zh 两包就位且值互不相同', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  const pairs = [
    ['commitBoxLabel', 'Commit message (⌘Enter to commit)', '提交信息（⌘Enter 提交）'],
    ['commitBoxPlaceholder', 'Describe the change', '填写提交信息'],
    ['commitButton', 'Commit', '提交'],
    ['generateMessage', 'Generate commit message', '生成提交信息'],
    ['generatingMessage', 'Generating…', '正在生成…'],
    ['commitDone', 'Committed.', '已提交。'],
    ['commitFailedPrefix', 'Commit failed: ', '提交失败：'],
    ['generateFailedPrefix', 'Message generation failed: ', '生成提交信息失败：'],
    ['commitNothingTitle', 'Nothing to commit', '没有可提交的更改'],
    ['commitNothingBody', 'Stage or edit a file first.', '请先暂存或修改文件。']
  ]
  for (const [key, enValue, zhValue] of pairs) {
    assert.equal(en[key], enValue, `en.${key}`)
    assert.equal(zh[key], zhValue, `zh.${key}`)
  }
})

test('TC-024-2 边界：两包 ui 键集完全一致（UI_KEYS 已同步）', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const key of ['commitBoxLabel', 'commitBoxPlaceholder', 'commitButton', 'generateMessage', 'generatingMessage', 'commitDone', 'commitFailedPrefix', 'generateFailedPrefix', 'commitNothingTitle', 'commitNothingBody']) {
    assert.equal(key in en, true, `en.${key} 应存在`)
    assert.equal(key in zh, true, `zh.${key} 应存在`)
  }
})

test('TC-024-3 异常：未知 locale 回落 EN 的提交文案', () => {
  assert.equal(stringsFor('fr').ui.commitButton, 'Commit')
  assert.equal(stringsFor(undefined).ui.generateMessage, 'Generate commit message')
})

// ---- DP-20261221-03 (REQ-008): branch-switch copy in both packs ----

test('TC-008-1 正常：切换分支四键在 en/zh 两包就位且值互不相同', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  const pairs = [
    ['rowMenuSwitchTo', 'Switch to {name}', '切换到 {name}'],
    ['switchConfirmBody', 'Switch to branch {name}?', '是否确定切换到 {name}？'],
    ['switchWarningTitle', 'Cannot switch branch', '无法切换分支'],
    [
      'switchDirtyWarning',
      'The current branch has {count} uncommitted changes (including untracked files). Commit or discard them before switching branches.',
      '当前分支有 {count} 个未提交的更改（含未跟踪文件），请先提交或丢弃后再切换分支。'
    ]
  ]
  for (const [key, enValue, zhValue] of pairs) {
    assert.equal(en[key], enValue, `en.${key}`)
    assert.equal(zh[key], zhValue, `zh.${key}`)
    assert.equal(hasChinese(zh[key]), true, `zh.${key} 须含中文`)
    assert.equal(hasChinese(en[key]), false, `en.${key} 不得含中文`)
    assert.notEqual(en[key], zh[key], `${key} 两包值应不同`)
  }
})

test('TC-008-2 边界：占位符 {name}/{count} 在两包一致并保留', () => {
  const en = stringsFor('en').ui
  const zh = stringsFor('zh-CN').ui
  assert.equal(placeholdersOf(zh.rowMenuSwitchTo), placeholdersOf(en.rowMenuSwitchTo))
  assert.equal(placeholdersOf(en.rowMenuSwitchTo), '{name}')
  assert.equal(placeholdersOf(zh.switchConfirmBody), placeholdersOf(en.switchConfirmBody))
  assert.equal(placeholdersOf(en.switchConfirmBody), '{name}')
  assert.equal(placeholdersOf(zh.switchDirtyWarning), placeholdersOf(en.switchDirtyWarning))
  assert.equal(placeholdersOf(en.switchDirtyWarning), '{count}')
})

test('TC-008-3 异常：缺失任一新键时键集门禁失败（校验用例本身有效）', () => {
  const en = stringsFor('en')
  const zh = stringsFor('zh-CN')
  const mutilated = { ...zh, ui: { ...zh.ui } }
  delete mutilated.ui.switchWarningTitle
  assert.notEqual(keyList(mutilated.ui), keyList(en.ui), '删除新键后键集门禁必须失败')
  assert.equal(keyList(zh.ui), keyList(en.ui), '真实两包键集一致')
})

test('版本提示保留版本后缀和源码短提交，按语言显示 UTC 构建时间', () => {
  const time = '2026-01-02T03:04:05.678Z'
  assert.equal(versionTitle('zh-CN', 'v1.2.3-dev', 'abc1234567', time),
    'v1.2.3-dev\n提交：abc1234567\n构建时间：2026-01-02 03:04:05 UTC')
  assert.equal(versionTitle('en', 'v1.2.3', 'abc1234567', time),
    'v1.2.3\nCommit: abc1234567\nBuilt: 2026-01-02 03:04:05 UTC')
})
