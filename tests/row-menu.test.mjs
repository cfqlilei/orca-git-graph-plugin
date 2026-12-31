// TC-001 row context-menu model (REQ-001 / REQ-006..011, plan DP-20261201-11 §6.2.3 item 2): the
// grouped, visibility-filtered item list the row menu renders, as a pure function over one
// TableRowVM plus the panel facts (root repository, remote, workspace path, busy, branch names).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowMenuOf, switchTargetOf } from '../src/logic/row-menu.mjs'

const SHA = 'a'.repeat(40)

/** One commit row view model carrying a refs decoration. */
function commitRow(refs) {
  return {
    kind: 'commit',
    sha: SHA,
    datetime: '2026-11-01 10:00',
    refs,
    message: 'm',
    author: 'A',
    files: null,
    insertions: null,
    deletions: null,
    isHead: false
  }
}

/** Full panel facts: root repository, remote and path loaded, idle, main is a local branch. */
function ctxOf(overrides = {}) {
  return {
    rootRepo: true,
    hasRemote: true,
    hasWorkspacePath: true,
    busy: false,
    writeSupported: true,
    localBranches: new Set(['main']),
    ...overrides
  }
}

/** Item ids per group. */
function idsOf(groups) {
  return groups.map((group) => group.map((item) => item.id))
}

test('TC-001-1 正常：根仓库提交行生成三组完整菜单（fetch/pull；创建切换复制；复制地址路径）', () => {
  const groups = rowMenuOf(commitRow(['HEAD -> main', 'main', 'tag: v1']), ctxOf())
  assert.deepEqual(idsOf(groups), [
    ['fetch', 'pull'],
    ['createBranch', 'switchBranch', 'copyBranch', 'copyTag', 'copySha'],
    ['copyRemote', 'copyPath']
  ])
  assert.equal(groups.flat().every((item) => item.disabled !== true), true, '空闲时全部项可点')
})

test('TC-001-2 边界：WIP 行返回 null', () => {
  assert.equal(rowMenuOf({ ...commitRow([]), kind: 'wip', sha: 'WIP' }, ctxOf()), null)
})

test('支持子仓库获取时仅开放 Fetch，忙碌期间不可重复获取', () => {
  const row = commitRow(['HEAD -> main'])
  const context = ctxOf({ rootRepo: false, fetchRepositorySupported: true })
  const groups = rowMenuOf(row, context)
  assert.deepEqual(idsOf(groups), [['fetch'], ['copyBranch', 'copySha'], ['copyRemote', 'copyPath']])
  assert.equal(groups[0][0].disabled === true, false)
  assert.equal(rowMenuOf(row, { ...context, busy: true })[0][0].disabled, true)
})

test('TC-001-2 边界：非根仓库隐藏 fetch/pull 与创建/切换，复制项保留', () => {
  const groups = rowMenuOf(commitRow(['HEAD -> main', 'tag: v1']), ctxOf({ rootRepo: false }))
  assert.deepEqual(idsOf(groups), [['copyBranch', 'copyTag', 'copySha'], ['copyRemote', 'copyPath']])
})

test('TC-001-2 边界：tag 主徽标与空 refs 不生成 copyBranch，远端主徽标生成，无 tag 不生成 copyTag', () => {
  const tagOnly = rowMenuOf(commitRow(['tag: v1']), ctxOf())
  assert.deepEqual(idsOf(tagOnly), [['fetch', 'pull'], ['createBranch', 'switchBranch', 'copyTag', 'copySha'], ['copyRemote', 'copyPath']])
  const remoteOnly = rowMenuOf(commitRow(['origin/main']), ctxOf())
  assert.deepEqual(idsOf(remoteOnly), [['fetch', 'pull'], ['createBranch', 'switchBranch', 'copyBranch', 'copySha'], ['copyRemote', 'copyPath']])
  const bare = rowMenuOf(commitRow([]), ctxOf())
  assert.deepEqual(idsOf(bare), [['fetch', 'pull'], ['createBranch', 'switchBranch', 'copySha'], ['copyRemote', 'copyPath']])
})

// ---- DP-20261221-02 (REQ-002): remote-tracking refs copy their full ref name, and an expanded
// ref right-click resolves the copy rule from the clicked ref ----

test('TC-002-1 正常：远端主徽标与远端 targetRef 均生成 copyBranch', () => {
  const remotePrimary = rowMenuOf(commitRow(['origin/main']), ctxOf())
  assert.deepEqual(idsOf(remotePrimary), [
    ['fetch', 'pull'],
    ['createBranch', 'switchBranch', 'copyBranch', 'copySha'],
    ['copyRemote', 'copyPath']
  ])
  const targetRemote = rowMenuOf(commitRow(['tag: v1']), ctxOf({ targetRef: 'origin/feat/x' }))
  assert.deepEqual(idsOf(targetRemote), [
    ['fetch', 'pull'],
    ['createBranch', 'switchBranch', 'copyBranch', 'copyTag', 'copySha'],
    ['copyRemote', 'copyPath']
  ])
})

test('TC-002-2 边界：tag 行配合远端 targetRef 仍生成 copyBranch，tag targetRef 不生成，HEAD 与本地分支不变', () => {
  assert.equal(idsOf(rowMenuOf(commitRow(['tag: v1']), ctxOf({ targetRef: 'origin/x' })))[1].includes('copyBranch'), true)
  assert.equal(idsOf(rowMenuOf(commitRow(['HEAD -> main']), ctxOf({ targetRef: 'tag: v1' })))[1].includes('copyBranch'), false)
  assert.equal(idsOf(rowMenuOf(commitRow(['HEAD -> main']), ctxOf()))[1].includes('copyBranch'), true)
  assert.equal(idsOf(rowMenuOf(commitRow(['main']), ctxOf()))[1].includes('copyBranch'), true)
  // An empty targetRef falls back to the row's own refs
  assert.equal(idsOf(rowMenuOf(commitRow(['origin/main']), ctxOf({ targetRef: '' })))[1].includes('copyBranch'), true)
})

test('TC-002-3 异常：空 refs 且无 targetRef 不生成 copyBranch，WIP 无菜单，分组顺序与空组过滤不变', () => {
  const bare = rowMenuOf(commitRow([]), ctxOf())
  assert.deepEqual(idsOf(bare), [['fetch', 'pull'], ['createBranch', 'switchBranch', 'copySha'], ['copyRemote', 'copyPath']])
  assert.equal(rowMenuOf({ ...commitRow(['origin/main']), kind: 'wip', sha: 'WIP' }, ctxOf({ targetRef: 'origin/main' })), null)
  const noAddress = rowMenuOf(commitRow(['origin/main']), ctxOf({ hasRemote: false, hasWorkspacePath: false }))
  assert.deepEqual(idsOf(noAddress), [['fetch', 'pull'], ['createBranch', 'switchBranch', 'copyBranch', 'copySha']])
})

test('TC-001-2 边界：斜杠命名的本地分支仍算分支主徽标', () => {
  const groups = rowMenuOf(commitRow(['HEAD -> feature/x']), ctxOf({ localBranches: new Set(['feature/x']) }))
  assert.deepEqual(idsOf(groups), [['fetch', 'pull'], ['createBranch', 'switchBranch', 'copyBranch', 'copySha'], ['copyRemote', 'copyPath']])
})

test('TC-001-2 边界：无远端不生成 copyRemote，路径未加载不生成 copyPath，空组不生成', () => {
  const groups = rowMenuOf(commitRow([]), ctxOf({ hasRemote: false, hasWorkspacePath: false, rootRepo: false }))
  assert.deepEqual(idsOf(groups), [['copySha']])
})

test('TC-001-3 异常：忙碌时写项全部禁用，复制项仍可用', () => {
  const groups = rowMenuOf(commitRow(['HEAD -> main', 'tag: v1']), ctxOf({ busy: true }))
  const items = groups.flat()
  const writeIds = ['fetch', 'pull', 'createBranch', 'switchBranch']
  for (const item of items.filter((entry) => writeIds.includes(entry.id))) {
    assert.equal(item.disabled, true, `${item.id} 忙碌时必须禁用`)
  }
  for (const item of items.filter((entry) => !writeIds.includes(entry.id))) {
    assert.notEqual(item.disabled, true, `${item.id} 复制项忙碌时仍可用`)
  }
})

test('TC-001-3 异常：重复调用不产生重复条目，组内顺序固定', () => {
  const first = rowMenuOf(commitRow(['HEAD -> main', 'tag: v1']), ctxOf())
  const second = rowMenuOf(commitRow(['HEAD -> main', 'tag: v1']), ctxOf())
  assert.deepEqual(idsOf(second), idsOf(first))
  assert.equal(second.flat().length, new Set(second.flat().map((item) => item.id)).size, '条目 id 不重复')
})

test('TC-001-4 边界：宿主没有写能力时只留复制项', () => {
  const groups = rowMenuOf(commitRow(['HEAD -> main', 'tag: v1']), ctxOf({ writeSupported: false }))
  const ids = idsOf(groups).flat()
  for (const id of ['fetch', 'pull', 'createBranch', 'switchBranch', 'switchToBranch']) {
    assert.equal(ids.includes(id), false, `${id} 无写能力时不得出现`)
  }
  assert.ok(ids.includes('copySha'), '复制项与写能力无关')
})

// ---- DP-20261221-03 (REQ-001 / REQ-002 / REQ-007): branch-switch item on local-branch refs ----

test('TC-001-1 正常：主徽标右键本地非当前分支生成 switchToBranch 并排在 switchBranch 之后', () => {
  const row = commitRow(['HEAD -> feat/x'])
  const ctx = ctxOf({ localBranches: new Set(['main', 'feat/x']), currentBranch: 'main', fromBadge: true })
  assert.equal(switchTargetOf(row, ctx), 'feat/x')
  const groups = rowMenuOf(row, ctx)
  assert.deepEqual(idsOf(groups), [
    ['fetch', 'pull'],
    ['createBranch', 'switchBranch', 'switchToBranch', 'copyBranch', 'copySha'],
    ['copyRemote', 'copyPath']
  ])
  assert.equal(groups[1].find((item) => item.id === 'switchToBranch').disabled, false)
})

test('TC-001-1 正常：展开项 targetRef 本地非当前分支同样生成 switchToBranch', () => {
  const row = commitRow(['HEAD -> main'])
  const ctx = ctxOf({
    localBranches: new Set(['main', 'review/isolated']),
    currentBranch: 'main',
    targetRef: 'review/isolated'
  })
  assert.equal(switchTargetOf(row, ctx), 'review/isolated')
  assert.deepEqual(idsOf(rowMenuOf(row, ctx))[1], [
    'createBranch',
    'switchBranch',
    'switchToBranch',
    'copyBranch',
    'copySha'
  ])
})

test('TC-001-2 边界：主徽标为当前分支、fromBadge 缺省且无 targetRef 时不生成 switchToBranch', () => {
  const arrowCurrent = commitRow(['HEAD -> main', 'main'])
  const currentCtx = ctxOf({ currentBranch: 'main', fromBadge: true })
  assert.equal(switchTargetOf(arrowCurrent, currentCtx), null)
  assert.equal(idsOf(rowMenuOf(arrowCurrent, currentCtx))[1].includes('switchToBranch'), false)
  const bareCurrent = commitRow(['main'])
  assert.equal(switchTargetOf(bareCurrent, currentCtx), null)
  assert.equal(idsOf(rowMenuOf(bareCurrent, currentCtx))[1].includes('switchToBranch'), false)
  // A plain row right-click carries neither fromBadge nor targetRef: no switch item.
  const plain = rowMenuOf(
    commitRow(['HEAD -> feat/x']),
    ctxOf({ localBranches: new Set(['main', 'feat/x']), currentBranch: 'main' })
  )
  assert.equal(idsOf(plain)[1].includes('switchToBranch'), false)
})

test('TC-001-3 异常：tag/远端/空 refs/非本地/WIP 均不生成 switchToBranch', () => {
  const base = { localBranches: new Set(['main', 'feat/x']), currentBranch: 'main', fromBadge: true }
  for (const refs of [['tag: v1'], ['origin/x'], [], ['not-local']]) {
    const row = commitRow(refs)
    assert.equal(switchTargetOf(row, ctxOf(base)), null, `refs ${JSON.stringify(refs)}`)
    assert.equal(idsOf(rowMenuOf(row, ctxOf(base)))[1].includes('switchToBranch'), false)
  }
  const wip = { ...commitRow(['feat/x']), kind: 'wip', sha: 'WIP' }
  assert.equal(rowMenuOf(wip, ctxOf(base)), null)
  // Expanded targetRef must also be a local non-current branch.
  const remoteTarget = ctxOf({ targetRef: 'origin/x', currentBranch: 'main', localBranches: new Set(['main']) })
  assert.equal(switchTargetOf(commitRow(['tag: v1']), remoteTarget), null)
  const currentTarget = ctxOf({ targetRef: 'main', currentBranch: 'main', localBranches: new Set(['main']) })
  assert.equal(switchTargetOf(commitRow(['tag: v1']), currentTarget), null)
})

test('TC-007-1 正常：目标合法且空闲时 switchToBranch 可点', () => {
  const ctx = ctxOf({ localBranches: new Set(['main', 'feat/x']), currentBranch: 'main', fromBadge: true })
  const item = rowMenuOf(commitRow(['feat/x']), ctx).flat().find((entry) => entry.id === 'switchToBranch')
  assert.deepEqual(item, { id: 'switchToBranch', disabled: false })
})

test('TC-007-2 边界：忙碌时 switchToBranch 禁用，非根仓库或无写能力时不出现', () => {
  const base = { localBranches: new Set(['main', 'feat/x']), currentBranch: 'main', fromBadge: true }
  const busy = rowMenuOf(commitRow(['feat/x']), ctxOf({ ...base, busy: true }))
    .flat()
    .find((entry) => entry.id === 'switchToBranch')
  assert.equal(busy.disabled, true)
  assert.equal(
    idsOf(rowMenuOf(commitRow(['feat/x']), ctxOf({ ...base, rootRepo: false }))).flat().includes('switchToBranch'),
    false
  )
  assert.equal(
    idsOf(rowMenuOf(commitRow(['feat/x']), ctxOf({ ...base, writeSupported: false }))).flat().includes('switchToBranch'),
    false
  )
})

test('TC-007-3 异常：普通行右键不出现，既有菜单顺序与项回归不变', () => {
  const row = commitRow(['HEAD -> main', 'tag: v1'])
  const plain = rowMenuOf(row, ctxOf({ currentBranch: 'main' }))
  assert.deepEqual(idsOf(plain), [
    ['fetch', 'pull'],
    ['createBranch', 'switchBranch', 'copyBranch', 'copyTag', 'copySha'],
    ['copyRemote', 'copyPath']
  ])
  const currentBadge = rowMenuOf(
    row,
    ctxOf({ localBranches: new Set(['main', 'feat/x']), currentBranch: 'main', fromBadge: true })
  )
  assert.equal(idsOf(currentBadge)[1].includes('switchToBranch'), false, '当前分支主徽标不生成切换项')
  assert.equal(idsOf(currentBadge)[1].includes('copyBranch'), true, '复制项保持')
})
