// TC-008/TC-010 (P4/P5 data plane): the async flows the components panel ran from atoms live in one
// injectable controller — load all, per-repo load, selection/linked loads, paging, debounced search,
// layout persistence and the host git-change event. Asserting them here is the compensation for an
// html panel having no mount() suite (F-008).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createController } from '../src/view/controller.mjs'
import { initialPanelState, restorePanelState } from '../src/state/store.mjs'
import { rowsOf } from '../src/state/rows.mjs'
import { wipVisibleOf } from '../src/state/select.mjs'
import { spanOf, windowStartOf } from '../src/logic/window.mjs'
import { layoutLanes } from '../src/logic/lane-layout.mjs'
import { LANE_PALETTE_SIZE } from '../src/graph/palette.mjs'

/** Deterministic clock/timers for the debounce paths. */
function fakeTimers() {
  const tasks = []
  return {
    setTimeout(fn, ms) {
      const handle = { fn, ms, cancelled: false }
      tasks.push(handle)
      return handle
    },
    clearTimeout(handle) {
      if (handle) {
        handle.cancelled = true
      }
    },
    /** Fire every pending, non-cancelled task once. */
    flush() {
      const pending = tasks.splice(0).filter((task) => !task.cancelled)
      for (const task of pending) {
        task.fn()
      }
    },
    pendingCount() {
      return tasks.filter((task) => !task.cancelled).length
    }
  }
}

/** Resolve every pending microtask (the stubs answer without timers). */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/** A focused-workspace context as the frame receives it (terminals carry no identity weight). */
function contextOf(workspaceId, extra = {}) {
  return { workspaceId, branch: 'main', displayName: workspaceId, ...extra }
}

/**
 * Per-workspace answers: every data-plane answer echoes the workspaceId it was called with, so a
 * leaked request from the previous workspace is visible in the assertions.
 */
function workspaceAnswers() {
  return {
    'workspace.location': () => ({ path: '/ws/focused' }),
    'repo.remote': (input) => ({ remotes: [{ name: 'origin', url: `git@${input.workspaceId}` }] }),
    'repos.scan': (input) => ({
      repos: [{ key: '', name: `repo-${input.workspaceId}`, relPath: '', branch: 'main', head: `commit-${input.workspaceId}`, isSubmodule: false }],
      revision: 'r'
    }),
    graphContext: (input) => ({
      branches: [{ name: 'main', sha: `commit-${input.workspaceId}`, isHead: true }, { name: 'feature', sha: `commit-${input.workspaceId}`, isHead: false }],
      tags: []
    }),
    'graph.load': (input) => ({
      commits: [{ sha: `commit-${input.workspaceId}`, parents: [], refs: [], message: 'm', author: 'A', email: 'a', date: '', statistics: null }],
      nextCursor: null,
      revision: 'r'
    }),
    'commit.files': (input) => ({
      files: [{ path: `${input.workspaceId}.txt`, status: 'M', add: 0, del: 0 }],
      summary: { add: 0, mod: 0, del: 0 }
    })
  }
}

/**
 * Two workspaces whose root repositories share one HEAD sha (two worktrees of one repository), so
 * the new workspace's default selection lands on the sha the old workspace had selected.
 */
function sharedHeadAnswers(overrides = {}) {
  return baseAnswers({
    ...workspaceAnswers(),
    'repos.scan': (input) => ({
      repos: [{ key: '', name: `repo-${input.workspaceId}`, relPath: '', branch: 'main', head: 'shared-sha', isSubmodule: false }],
      revision: 'r'
    }),
    graphContext: () => ({
      branches: [{ name: 'main', sha: 'shared-sha', isHead: true }],
      tags: []
    }),
    'graph.load': () => ({
      commits: [{ sha: 'shared-sha', parents: [], refs: ['main'], message: 'm', author: 'A', email: 'a', date: '', statistics: null }],
      nextCursor: null,
      revision: 'r'
    }),
    ...overrides
  })
}

/** Controller harness: real reducer, stub api, recording dispatches. */
function harness(options = {}) {
  const timers = fakeTimers()
  let state = initialPanelState(options.persisted)
  const dispatches = []
  // Startup layout restore mirrors index.tsx (storage reads feed initialPanelState)
  const restored = restorePanelState(options.storage ?? {})
  state = initialPanelState(restored)
  const api = {
    calls: [],
    async readContext() {
      if (!('readContext' in options)) {
        return { workspaceId: 'ws-1', branch: 'main', displayName: 'Main' }
      }
      return typeof options.readContext === 'function' ? options.readContext() : options.readContext
    },
    async request(name, input) {
      api.calls.push({ name, input })
      const answer = options.answers?.[name]
      if (answer instanceof Error) {
        throw answer
      }
      const data = typeof answer === 'function' ? await answer(input) : answer ?? {}
      if (name === 'graph.load') {
        const context = options.answers?.graphContext
        return { ...(typeof context === 'function' ? context(input) : context), ...data }
      }
      return data
    },
    async loadGraph(input) {
      return api.request('graph.load', input)
    },
    async storageGet(key) {
      return options.storage?.[key] ?? null
    },
    async storageSet(key, value) {
      api.storageWrites = [...(api.storageWrites ?? []), { key, value }]
    },
    onGitChanged(handler) {
      api.gitChanged = handler
      return { dispose() {} }
    },
    onWorkspaceChanged(handler) {
      api.workspaceChanged = handler
      return { dispose() {} }
    },
    onTheme(handler) {
      api.theme = handler
      return { dispose() {} }
    },
    locale() {
      return options.locale ?? 'en'
    }
  }
  const controller = createController({
    api,
    getState: () => state,
    dispatch(action) {
      dispatches.push(action)
      state = require_state_reducer(state, action)
    },
    locale: () => options.locale ?? 'en',
    timers,
    gitChangedDebounceMs: 300,
    gitChangedSuppressMs: options.gitChangedSuppressMs
  })
  return {
    api,
    controller,
    timers,
    dispatches,
    getState: () => state
  }
}

import { reduce } from '../src/state/store.mjs'

/** Apply one action through the real reducer (kept out of the harness literal for readability). */
function require_state_reducer(state, action) {
  return reduce(state, action)
}

/** Default answers: one repo at the root, one commit, no worktree changes. */
function baseAnswers(overrides = {}) {
  return {
    ping: { ok: true, write: true, stage: true },
    'workspace.location': () => ({ path: '/ws/focused' }),
    'repo.remote': (input) => ({ remotes: [{ name: 'origin', url: `git@${input.workspaceId}` }] }),
    'repos.scan': { repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head: 'h1', isSubmodule: false }], revision: 'r' },
    graphContext: {
      branches: [{ name: 'main', sha: 'h1', isHead: true }],
      tags: []
    },
    'graph.load': { commits: [{ sha: 'h1', parents: [], refs: ['main'], message: 'first', author: 'A', email: 'a@e', date: '2026-11-01T10:00:00+08:00', statistics: { files: 1, insertions: 1, deletions: 0 } }], nextCursor: null, revision: 'r' },
    'wip.status': { files: [], summary: { add: 0, mod: 0, del: 0 } },
    'commit.files': { files: [{ path: 'a.txt', status: 'M', add: 1, del: 1 }], summary: { add: 1, mod: 1, del: 0 } },
    'file.openDiff': { opened: true },
    ...overrides
  }
}

/** Commit fixture row (lane layout only reads sha/parents/refs). */
function row(sha, ...parents) {
  return { sha, parents, refs: [], message: 'm', author: 'A', email: 'a', date: '', statistics: null }
}

/** One merge-history block: a merge commit opening two lanes that continue into the next block. */
function mergeBlockRows(k) {
  return [row(`m${k}`, `l${k}`, `r${k}`), row(`l${k}`, `m${k + 1}`), row(`r${k}`, `m${k + 1}`)]
}

/** Cursor-aware graph.load answer: one row per 200-row block, history never ends. */
function endlessAnswers() {
  return (input) => ({
    commits: [row(`c${input.cursor}`)],
    nextCursor: input.cursor + 200,
    revision: 'r'
  })
}

/** Cursor-aware graph.load answer: the block after the first one is the last. */
function pagedToEnd() {
  return (input) => ({
    commits: [row(`c${input.cursor}`)],
    nextCursor: input.cursor === 0 ? 200 : null,
    revision: 'r'
  })
}

/** graph.load calls of one harness, in order. */
function graphCalls(h) {
  return h.api.calls.filter((call) => call.name === 'graph.load')
}

test('TC-008-1 正常：loadAll 读上下文 → ping → 扫仓 → 默认根仓 → 载入页面并选中首行', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const state = h.getState()
  assert.equal(state.workspaceId, 'ws-1')
  assert.equal(state.repoKey, '')
  assert.equal(state.commits.length, 1)
  assert.equal(state.selectedSha, 'h1', '默认选中 HEAD 行')
  const names = h.api.calls.map((call) => call.name)
  assert.deepEqual(names.slice(0, 5), ['workspace.location', 'ping', 'repos.scan', 'graph.load', 'wip.status'])
  const files = h.api.calls.find((call) => call.name === 'commit.files')
  assert.deepEqual(files.input, { workspaceId: 'ws-1', repoKey: '', sha: 'h1' })
  assert.equal(h.getState().files.status, 'ready')
})

test('TC-008-2 边界：无工作区上下文进入 noContext；ping 失败进入 hostTooOld 且不扫仓', async () => {
  const noContext = harness({ readContext: null, answers: baseAnswers() })
  await noContext.controller.loadAll()
  assert.equal(noContext.getState().error.kind, 'noContext')
  assert.equal(noContext.api.calls.length, 0)

  const tooOld = harness({ answers: baseAnswers({ ping: { ok: false } }) })
  await tooOld.controller.loadAll()
  assert.equal(tooOld.getState().error.kind, 'hostTooOld')
  assert.equal(tooOld.getState().error.retryable, false)
  assert.equal(tooOld.api.calls.some((call) => call.name === 'repos.scan'), false, '能力不足不再扫仓')
})

test('TC-008-3 异常：worker 报错按 classifyError 落级（unavailable → hostUnavailable，其余 readFailed）', async () => {
  const unreachable = Object.assign(new Error('host unreachable'), { code: 'unavailable' })
  const h = harness({ answers: baseAnswers({ 'repos.scan': unreachable }) })
  await h.controller.loadAll()
  assert.equal(h.getState().error.kind, 'hostUnavailable')
  assert.equal(h.getState().error.retryable, true)

  const failed = harness({ answers: baseAnswers({ 'graph.load': new Error('boom') }) })
  await failed.controller.loadAll()
  assert.equal(failed.getState().error.kind, 'readFailed')
  assert.equal(failed.getState().error.detail, 'boom')
})

test('TC-008-1 附：空仓清空选择并保持空态；默认选根仓而非子仓', async () => {
  const empty = harness({
    answers: baseAnswers({
      'repos.scan': { repos: [{ key: 'sub', name: 'sub', relPath: 'sub', branch: 'main', head: null, isSubmodule: false }], revision: 'r' },
      'graph.load': { commits: [], nextCursor: null, revision: 'r' },
      graphContext: { branches: [], tags: [] }
    })
  })
  await empty.controller.loadAll()
  assert.equal(empty.getState().repoKey, 'sub', '无根仓时选第一个')
  assert.equal(empty.getState().selectedSha, null)
  assert.equal(empty.getState().files.status, 'idle')
})

test('TC-008-1 附：WIP 可见时默认选中 WIP 行且复用 wip.status 不重复请求', async () => {
  const h = harness({
    answers: baseAnswers({
      'wip.status': { files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false }], summary: { add: 0, mod: 1, del: 0 } }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP')
  assert.equal(h.api.calls.filter((call) => call.name === 'commit.files').length, 0, 'WIP 行复用 wip.status')
  assert.equal(h.getState().files.status, 'ready')
})

test('TC-003 切换同名分支时完整历史和真实 HEAD 均不变', async () => {
  const branches = [{ name: 'main', sha: 'h1', isHead: true }, { name: 'all', sha: 'a1' }, { name: 'current', sha: 'c1' }]
  const h = harness({ answers: baseAnswers({
    graphContext: { branches },
    'graph.load': { commits: [row('a1'), row('h1'), row('c1')], nextCursor: null }
  }) })
  await h.controller.loadAll()
  assert.equal(h.getState().branchFilter, 'HEAD')
  for (const [name, sha] of [['all', 'a1'], ['current', 'c1'], ['HEAD', 'h1']]) {
    await h.controller.switchBranch(name)
    assert.equal(h.getState().selectedSha, sha)
    assert.deepEqual(h.getState().mainlineReveal, { sha })
    assert.equal(h.getState().branchFilter, name)
    assert.deepEqual(h.getState().commits.map(c => c.sha), ['a1', 'h1', 'c1'])
    assert.equal(h.getState().repos[0].head, 'h1')
  }
  assert.ok(graphCalls(h).every(call => !('refs' in call.input)))
  assert.equal(actionCalls(h, 'branch.switch').length, 0)
})

test('TC-001 只靠刷新切到新工作区时重置分支和搜索', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  await h.controller.switchBranch('feature')
  h.controller.searchInput('old')
  context = contextOf('ws-2')
  await h.controller.loadAll()
  assert.equal(h.getState().branchFilter, 'HEAD')
  assert.equal(h.getState().search, '')
  assert.equal('refs' in graphCalls(h).at(-1).input, false)
  assert.equal(h.timers.pendingCount(), 0)
})

test('TC-002 子仓刷新保留指定范围，子仓移除后根仓按当前分支加载', async () => {
  const repos = [
    { key: '', name: 'root', relPath: '', branch: 'main', head: 'h1' },
    { key: 'sub', name: 'sub', relPath: 'sub', branch: 'main', head: 'h2' }
  ]
  const h = harness({ answers: baseAnswers({ 'graph.load': { commits: [row('h2'), row('h1')], nextCursor: null }, 'repos.scan': () => ({ repos: [...repos], revision: 'r' }) }) })
  await h.controller.loadAll()
  await h.controller.switchRepo('sub')
  await h.controller.switchBranch('main')
  await h.controller.loadAll()
  assert.equal(graphCalls(h).at(-1).input.repoKey, 'sub')
  assert.equal(h.getState().branchFilter, 'main')
  repos.pop()
  await h.controller.loadAll()
  assert.equal(graphCalls(h).at(-1).input.repoKey, '')
  assert.equal('refs' in graphCalls(h).at(-1).input, false)
})

test('TC-001 分支或仓库切换应取消上一范围的搜索计时器', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.searchInput('old')
  await h.controller.switchBranch('main')
  assert.equal(h.timers.pendingCount(), 0)
  h.controller.searchInput('hidden')
  await h.controller.switchRepo('')
  assert.equal(h.timers.pendingCount(), 0)
})

test('TC-001 当前分支加载失败时不扩展历史范围', async () => {
  const h = harness({ answers: baseAnswers({ 'graph.load': () => { throw new Error('history unavailable') } }) })
  await h.controller.loadAll()
  assert.deepEqual(graphCalls(h).map(({ input }) => 'refs' in input), [false])
  assert.equal(h.getState().branchFilter, 'HEAD')
  assert.ok(h.getState().error)
})

test('TC-008-2 附：切分支锚定筛选并重置会话；切仓库重置分支/搜索/选择', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.switchBranch('feature')
  const graphCall = h.api.calls.filter((call) => call.name === 'graph.load').at(-1)
  assert.equal('refs' in graphCall.input, false)
  assert.equal(h.getState().branchFilter, 'feature')
  assert.equal('highlightSha' in h.getState(), false, '分支选择不额外写入高亮状态')
  assert.equal(h.getState().selectedSha, null)
  assert.equal(h.getState().error.kind, 'readFailed')
  h.timers.flush()
  await new Promise((resolve) => setTimeout(resolve, 0))

  h.controller.searchInput('abc')
  await h.controller.switchRepo('')
  assert.equal(h.getState().search, '')
  assert.equal(h.getState().branchFilter, 'HEAD')
  assert.equal('refs' in graphCalls(h).at(-1).input, false)
  assert.equal(h.getState().selectedSha, 'h1')
})

test('TC-006 WIP 保持真实归属，手动切主线清空搜索并选中真实提交', async () => {
  const h = harness({ answers: baseAnswers({
    graphContext: { branches: [{ name: 'main', sha: 'h1', isHead: true }, { name: 'feature', sha: 'f1' }] },
    'graph.load': { commits: [row('h1', 'h0'), row('f1', 'h0'), row('h0')], nextCursor: null },
    'wip.status': wipWithFile()
  }) })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP')
  h.controller.searchInput('abc')
  await h.controller.switchBranch('feature')
  const state = h.getState()
  assert.equal('refs' in graphCalls(h).at(-1).input, false)
  assert.equal('search' in graphCalls(h).at(-1).input, false)
  assert.equal(state.branchFilter, 'feature')
  assert.equal(state.search, '')
  assert.equal(state.selectedSha, 'f1')
  const head = state.repos[0].head
  const rows = rowsOf(state.commits, {
    headSha: head, repoBranch: 'main', wip: state.wip, wipVisible: wipVisibleOf(state.wip, head), wipLabel: 'Working changes'
  })
  assert.deepEqual(rows.map(item => item.sha), ['WIP', 'h1', 'f1', 'h0'])
  assert.equal(actionCalls(h, 'commit.files').at(-1).input.sha, 'f1')
  await h.controller.selectRow('WIP')
  assert.equal(h.getState().mainlineReveal, null)
  await h.controller.stagePaths(['a.txt'])
  assert.equal(h.getState().branchFilter, 'feature')
  assert.equal(h.getState().selectedSha, 'WIP')
  assert.equal(actionCalls(h, 'branch.switch').length, 0)
  await h.controller.switchBranch('HEAD')
  assert.equal(h.getState().selectedSha, 'h1')
  assert.equal(actionCalls(h, 'commit.files').at(-1).input.sha, 'h1')
})

test('TC-007 跨千条定位，回首页后可追加至最后一页且种子与完整排线一致', async () => {
  const commits = Array.from({ length: 1200 }, (_, n) => row('c' + n, 'c' + (n + 1)))
  let tip = 'c1077'
  const h = harness({ answers: baseAnswers({
    'repos.scan': { repos: [{ key: '', relPath: '', head: 'c0' }] },
    graphContext: () => ({ branches: [{ name: 'work/b', sha: tip }] }),
    'graph.load': ({ cursor, limit }) => ({
      commits: commits.slice(cursor, cursor + limit),
      nextCursor: cursor + limit < commits.length ? cursor + limit : null
    }),
    'wip.status': wipWithFile()
  }) })
  await h.controller.loadAll()
  await h.controller.switchBranch('work/b')
  const state = h.getState()
  assert.deepEqual(graphCalls(h).slice(1).map(c => [c.input.cursor, c.input.limit]), [0, 200, 400, 600, 800, 1000].map(n => [n, 200]))
  assert.equal(spanOf(state.blocks), 1000)
  assert.equal(windowStartOf(state.blocks), 200)
  assert.equal(state.hasMoreOlder, false)
  assert.deepEqual(state.mainlineReveal, { sha: tip })
  assert.equal(state.selectedSha, tip)
  assert.equal(actionCalls(h, 'commit.files').at(-1).input.sha, tip)
  const opts = { mainlineSha: tip, headSha: 'c0' }
  const full = layoutLanes([row('WIP', 'c0'), ...commits], opts)
  assert.deepEqual(layoutLanes(state.commits, { ...opts, seed: state.windowSeed }).items, full.items.slice(201))
  await h.controller.loadNewerBlock()
  assert.equal(windowStartOf(h.getState().blocks), 0)
  assert.equal(h.getState().mainlineReveal, null)
  assert.equal(h.getState().hasMoreOlder, true)
  assert.equal(h.getState().windowSeed, null)
  await h.controller.loadOlderBlock()
  assert.deepEqual(h.getState().windowSeed, state.windowSeed)
  assert.equal(h.getState().commits.at(-1).sha, 'c1199')
  await h.controller.loadNewerBlock()
  await h.controller.switchBranch('work/b')
  assert.equal(h.getState().selectedSha, tip)
  assert.deepEqual(h.getState().mainlineReveal, { sha: tip })
  assert.notEqual(h.getState().mainlineReveal, state.mainlineReveal)
  assert.equal(windowStartOf(h.getState().blocks), 200)
  tip = 'c208'
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, tip)
  assert.deepEqual(h.getState().mainlineReveal, { sha: tip })
  assert.equal(h.getState().blocks.length, 2)
})

test('TC-007 已删除分支、缺失提交和停滞游标明确报错并清空旧详情', async () => {
  for (const [branches, nextCursor] of [[[], null], [[{ name: 'b', sha: 'missing' }], null], [[{ name: 'b', sha: 'missing' }], 0]]) {
    const h = harness({ answers: baseAnswers({
      graphContext: { branches },
      'graph.load': { commits: [row('h1')], nextCursor }
    }) })
    await h.controller.loadAll()
    await h.controller.switchBranch('b')
    assert.equal(h.getState().error?.kind, 'readFailed')
    assert.ok(h.getState().error.detail)
    assert.equal(h.getState().selectedSha, null)
    assert.equal(h.getState().mainlineReveal, null)
    assert.equal(h.getState().files.status, 'idle')
    assert.equal(graphCalls(h).length, 2)
  }
})

test('TC-009 主线定位期间再次切换，丢弃旧分支的后续页', async () => {
  let finish
  const h = harness({ answers: baseAnswers({
    graphContext: { branches: [{ name: 'b', sha: 'tip' }] },
    'graph.load': ({ cursor }) => cursor === 0
      ? { commits: [row('h1')], nextCursor: 200 }
      : new Promise(resolve => { finish = resolve })
  }) })
  await h.controller.loadAll()
  const pending = h.controller.switchBranch('b')
  await flush()
  assert.equal(typeof finish, 'function')
  await h.controller.switchBranch('HEAD')
  finish({ commits: [row('tip')], nextCursor: null })
  await pending
  assert.equal(h.getState().selectedSha, 'h1')
  assert.deepEqual(h.getState().mainlineReveal, { sha: 'h1' })
  assert.equal(h.getState().blocks.length, 1)
  assert.equal(h.getState().loading, false)
})


test('TC-001-1/TC-006-1 正常：loadOlderBlock 以 windowEnd 为 cursor、200 为 limit 追加更旧块', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  assert.equal(h.getState().blocks.length, 1, '首载只有一个块')
  assert.equal(h.getState().hasMoreOlder, true, 'nextCursor 非空推出更旧可用')
  await h.controller.loadOlderBlock()
  const state = h.getState()
  assert.equal(state.blocks.length, 2)
  assert.equal(spanOf(state.blocks), 400)
  assert.deepEqual(state.commits.map((commit) => commit.sha), ['c0', 'c200'], '追加到列表末尾')
  assert.equal(state.loadingKind, null, '落地复位加载方向')
  const call = graphCalls(h).at(-1)
  assert.equal(call.input.cursor, 200)
  assert.equal(call.input.limit, 200)
})

test('TC-001-3 异常：更旧块在途时再次触发不发第二次请求', async () => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let gateArmed = false
  const h = harness({
    answers: baseAnswers({
      ...endlessWithHeadAnswers(),
      'graph.load': async (input) => {
        if (gateArmed && input.cursor === 200) {
          await gate
        }
        return { commits: [row(`c${input.cursor}`)], nextCursor: input.cursor + 200, revision: 'r' }
      }
    })
  })
  await h.controller.loadAll()
  gateArmed = true
  const first = h.controller.loadOlderBlock()
  assert.equal(h.getState().loadingKind, 'older', '在途方向已记录')
  await h.controller.loadOlderBlock()
  assert.equal(graphCalls(h).length, 2, '首载一次 + 追加一次，在途期间零重复请求')
  release()
  await first
  assert.equal(h.getState().loadingKind, null)
  assert.equal(h.getState().blocks.length, 2)
})

test('TC-006-3 正常：loadNewerBlock 以 windowStart-200 前插；windowStart=0 时零请求', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  const initialCalls = graphCalls(h).length
  await h.controller.loadNewerBlock()
  assert.equal(graphCalls(h).length, initialCalls, 'windowStart=0 无可前插内容（canPrepend 为假）')
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  assert.equal(windowStartOf(h.getState().blocks), 200, '前置：裁顶后窗口不再含最新行')
  assert.equal(h.getState().loadingKind, null, '前置：更旧加载已落地')
  assert.notEqual(h.getState().windowSeed, null, '前置：裁顶后的头块带种子')
  await h.controller.loadNewerBlock()
  const call = graphCalls(h).at(-1)
  assert.equal(call.input.cursor, 0, 'max(0, windowStart-200)')
  assert.equal(call.input.limit, 200)
  const state = h.getState()
  assert.equal(windowStartOf(state.blocks), 0, '前插回最新块')
  assert.equal(spanOf(state.blocks), 1000, '超限时丢弃尾块')
  assert.equal(state.windowSeed, null, '前插回最新块取块 0 的种子（null）')
  assert.equal(state.loadingKind, null)
})

test('TC-003-1 正常：向下增长裁顶后剩余行 lane 与颜色与裁剪前一致（窗口前缀种子）', async () => {
  /** One block's rows: a merge commit opening two lanes that continue into the next block. */
  const blockRows = (k) => [row(`m${k}`, `l${k}`, `r${k}`), row(`l${k}`, `m${k + 1}`), row(`r${k}`, `m${k + 1}`)]
  const h = harness({
    answers: baseAnswers({
      'repos.scan': { repos: [{ key: '', relPath: '', head: 'm0' }] },
      'graph.load': (input) => ({
        commits: blockRows(input.cursor / 200),
        nextCursor: input.cursor < 1000 ? input.cursor + 200 : null,
        revision: 'r'
      })
    })
  })
  await h.controller.loadAll()
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  const state = h.getState()
  assert.equal(windowStartOf(state.blocks), 200, '前置：裁顶已发生')
  assert.notEqual(state.windowSeed, null, '裁顶续算了窗口前缀种子')
  const remaining = state.blocks.flatMap((block) => block.commits)
  const fullFlow = []
  for (let k = 0; k <= 5; k += 1) {
    fullFlow.push(...blockRows(k))
  }
  const headSha = h.getState().repos[0].head
  const full = layoutLanes(fullFlow, { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha })
  const seeded = layoutLanes(remaining, { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha, seed: state.windowSeed })
  assert.deepEqual(
    seeded.items.map((item) => [item.sha, item.laneIndex, item.colorIndex]),
    full.items.slice(3).map((item) => [item.sha, item.laneIndex, item.colorIndex]),
    '裁剪前后剩余行 lane 与颜色逐一相同'
  )
  assert.equal(seeded.laneCount, full.laneCount, '图形列宽不缩')
})

test('TC-003-2 边界：含 WIP 的空块裁顶后种子纳入 WIP 父边；空可见块裁剪后种子保持不变', async () => {
  const h = harness({
    answers: baseAnswers({
      'repos.scan': { repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head: 'h-missing', isSubmodule: false }], revision: 'r' },
      graphContext: { branches: [{ name: 'main', sha: 'h-missing', isHead: true }], tags: [] },
      'wip.status': {
        files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false }],
        summary: { add: 0, mod: 1, del: 0 }
      },
      'graph.load': (input) => ({
        commits: input.cursor === 0 ? [] : mergeBlockRows(input.cursor / 200),
        nextCursor: input.cursor < 1000 ? input.cursor + 200 : null,
        revision: 'r'
      })
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP', '前置：WIP 行可见')
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  const state = h.getState()
  assert.equal(windowStartOf(state.blocks), 200, '前置：裁掉了首块（空块）')
  assert.notEqual(state.windowSeed, null, '块 0 只剩 WIP 行时种子也纳入 WIP 父边')
  const remaining = state.blocks.flatMap((block) => block.commits)
  const fullFlow = [row('WIP', 'h-missing'), ...Array.from({ length: 5 }, (_, i) => mergeBlockRows(i + 1)).flat()]
  const headSha = h.getState().repos[0].head
  const full = layoutLanes(fullFlow, { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha })
  const seeded = layoutLanes(remaining, { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha, seed: state.windowSeed })
  assert.deepEqual(
    seeded.items.map((item) => [item.sha, item.laneIndex, item.colorIndex]),
    full.items.slice(1).map((item) => [item.sha, item.laneIndex, item.colorIndex]),
    '空块裁顶后剩余行与含 WIP 的整段布局逐行一致'
  )
  assert.equal(seeded.laneCount, full.laneCount, '图形列宽不缩')

  const empty = harness({
    answers: baseAnswers({
      'repos.scan': { repos: [{ key: '', relPath: '', head: 'a' }] },
      'graph.load': (input) => ({
        commits: input.cursor === 0 ? [row('a'), row('b')] : [],
        nextCursor: input.cursor + 200,
        revision: 'r'
      })
    })
  })
  await empty.controller.loadAll()
  for (let i = 0; i < 5; i += 1) {
    await empty.controller.loadOlderBlock()
  }
  const seededBefore = empty.getState().windowSeed
  assert.notEqual(seededBefore, null, '前置：首次裁顶由有行块触发')
  assert.equal(windowStartOf(empty.getState().blocks), 200, '前置：首块已丢弃')
  await empty.controller.loadOlderBlock()
  assert.equal(empty.getState().blocks.length, 5, '前置：第二次裁顶丢弃空块')
  assert.deepEqual(empty.getState().windowSeed, seededBefore, '空块裁剪后窗口种子保持不变')
})

test('TC-003-3 异常：裁顶后逐块前插，恢复块按块取回种子，重新入窗行与整段布局一致', async () => {
  const h = harness({
    answers: baseAnswers({
      'repos.scan': { repos: [{ key: '', relPath: '', head: 'm0' }] },
      'graph.load': (input) => ({
        commits: mergeBlockRows(input.cursor / 200),
        nextCursor: input.cursor < 1400 ? input.cursor + 200 : null,
        revision: 'r'
      })
    })
  })
  const fullFlow = Array.from({ length: 8 }, (_, k) => mergeBlockRows(k)).flat()
  await h.controller.loadAll()
  const headSha = h.getState().repos[0].head
  const full = layoutLanes(fullFlow, { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha })
  for (let i = 0; i < 7; i += 1) {
    await h.controller.loadOlderBlock()
  }
  assert.equal(windowStartOf(h.getState().blocks), 600, '前置：窗口裁顶到块 600')
  for (const cursor of [400, 200, 0]) {
    await h.controller.loadNewerBlock()
    const state = h.getState()
    assert.equal(windowStartOf(state.blocks), cursor, `前插到块 ${cursor}`)
    const seeded = layoutLanes(state.commits, { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha, seed: state.windowSeed })
    const offset = (cursor / 200) * 3
    assert.deepEqual(
      seeded.items.map((item) => [item.sha, item.laneIndex, item.colorIndex]),
      full.items.slice(offset, offset + seeded.items.length).map((item) => [item.sha, item.laneIndex, item.colorIndex]),
      `块 ${cursor} 前插后行 lane/颜色与整段布局一致`
    )
    assert.ok(
      seeded.laneCount >= Math.max(...seeded.items.map((item) => item.laneIndex + 1)),
      `块 ${cursor} 前插后图形列宽覆盖窗口泳道`
    )
  }
  assert.equal(h.getState().blocks[0].start, 0)
  assert.equal(h.getState().windowSeed, null, '回到最新块取块 0 的种子（null）')
})

test('D-08 异常：裁顶后窗口带种子布局；窗口不含最新块时不纳入 WIP', async () => {
  const h = harness({
    answers: baseAnswers({
      'repos.scan': { repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head: 'm0', isSubmodule: false }], revision: 'r' },
      graphContext: { branches: [{ name: 'main', sha: 'm0', isHead: true }], tags: [] },
      'wip.status': {
        files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false }],
        summary: { add: 0, mod: 1, del: 0 }
      },
      'graph.load': (input) => ({
        commits: mergeBlockRows(input.cursor / 200),
        nextCursor: input.cursor < 1200 ? input.cursor + 200 : null,
        revision: 'r'
      })
    })
  })
  await h.controller.loadAll()
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  const state = h.getState()
  assert.equal(windowStartOf(state.blocks), 200, '前置：窗口已裁顶')
  assert.notEqual(state.windowSeed, null, '前置：裁顶后带窗口种子')
  const headSha = state.repos[0].head
  const prefix = [row('WIP', headSha), ...mergeBlockRows(0)]
  const full = layoutLanes([...prefix, ...state.commits], { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha })
  const seeded = layoutLanes(state.commits, { paletteSize: LANE_PALETTE_SIZE, headSha, mainlineSha: headSha, seed: state.windowSeed })
  assert.deepEqual(seeded.items, full.items.slice(prefix.length), '裁顶后的输入、输出、轨道位置及颜色与完整布局一致')
  assert.equal(seeded.items[0].input.length, 2, '裁顶后的共同祖先仍接收两个子节点的连线')
  assert.equal(seeded.items.length, state.commits.length, '裁顶窗口按提交行布局')
  assert.equal(seeded.items.some((item) => item.sha === 'WIP'), false, '窗口不含最新块时 WIP 不参与布局')
})

test('TC-009-1 正常：切分支把窗口重置为最新单块并清空种子', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  assert.notEqual(h.getState().windowSeed, null, '前置：窗口已裁顶且带种子')
  await h.controller.switchBranch('main')
  const state = h.getState()
  assert.equal(state.blocks.length, 1, '窗口重置为最新单块')
  assert.equal(windowStartOf(state.blocks), 0)
  assert.equal(state.windowSeed, null, '分支锚定重开窗口')
  assert.equal(graphCalls(h).at(-1).input.cursor, 0, '请求从 cursor=0 起')
})

test('TC-009-2 边界：搜索去抖后从 cursor=0 重开窗口，只发一次请求', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  await h.controller.loadOlderBlock()
  assert.equal(h.getState().blocks.length, 2, '前置：窗口已增长')
  const before = graphCalls(h).length
  h.controller.searchInput('c2')
  h.timers.flush()
  await flush()
  assert.equal(graphCalls(h).length, before + 1, '去抖后只发一次请求')
  const state = h.getState()
  assert.equal(state.blocks.length, 1)
  assert.equal(state.windowSeed, null)
  assert.equal(graphCalls(h).at(-1).input.cursor, 0)
})

test('TC-009-3 异常：git 变更事件去抖后重载最新块并丢弃旧窗口', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  await h.controller.loadOlderBlock()
  h.controller.onGitChanged({ workspaceId: 'ws-1', repoId: 'p' })
  assert.equal(h.getState().blocks.length, 2, '前置：去抖期间旧窗口仍在')
  h.timers.flush()
  await flush()
  const state = h.getState()
  assert.equal(state.blocks.length, 1, '旧窗口不残留')
  assert.equal(windowStartOf(state.blocks), 0)
  assert.equal(graphCalls(h).at(-1).input.cursor, 0)
})

test('TC-011-1/2 正常/边界：追加失败保留窗口行、复位方向，再次触发可重发', async () => {
  const answers = endlessWithHeadAnswers()
  const h = harness({ answers })
  await h.controller.loadAll()
  answers['graph.load'] = new Error('boom')
  await h.controller.loadOlderBlock()
  const failed = h.getState()
  assert.equal(failed.blocks.length, 1, '失败保留已有块')
  assert.deepEqual(failed.commits.map((commit) => commit.sha), ['c0'])
  assert.equal(failed.loadingKind, null, '方向复位')
  assert.equal(failed.error.kind, 'readFailed')
  assert.equal(failed.error.detail, 'boom')
  answers['graph.load'] = endlessAnswers()
  await h.controller.loadOlderBlock()
  assert.equal(h.getState().blocks.length, 2, '再次触发发出新请求（非自动重试）')
  assert.equal(graphCalls(h).length, 3, '首载 + 失败一次 + 重发一次')
})

test('TC-007-3 异常：窗口到达更旧数据末尾后不再追加请求', async () => {
  const h = harness({ answers: { ...endlessWithHeadAnswers(), 'graph.load': pagedToEnd() } })
  await h.controller.loadAll()
  await h.controller.loadOlderBlock()
  assert.equal(h.getState().hasMoreOlder, false, '末页响应收起更旧可用')
  const before = graphCalls(h).length
  await h.controller.loadOlderBlock()
  assert.equal(graphCalls(h).length, before, 'hasMoreOlder=false 后零新请求')
})

test('TC-012-1 正常：显示变更列按窗口内块逐块重拉，全部携带 includeStatistics', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  const before = h.getState()
  assert.equal(windowStartOf(before.blocks), 200, '前置：窗口不再含最新块')
  const callCount = graphCalls(h).length
  await h.controller.toggleColumn('changes')
  const refetch = graphCalls(h).slice(callCount)
  assert.deepEqual(
    refetch.map((call) => call.input.cursor),
    [200, 400, 600, 800, 1000],
    '按块重拉 [windowStart, windowEnd)'
  )
  assert.equal(refetch.every((call) => call.input.includeStatistics === true), true, '每块携带统计')
  assert.equal(refetch.every((call) => call.input.limit === 200), true)
  assert.deepEqual(
    h.getState().blocks.map((block) => block.start),
    [200, 400, 600, 800, 1000],
    '保持块边界'
  )
  assert.deepEqual(h.getState().windowSeed, before.windowSeed, '种子保持')
  assert.equal(h.getState().hasMoreOlder, true, '末次响应仍带游标 → 更旧可用保持')
})

test('TC-012-2 边界：单块窗口只重拉 1 次', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  const before = graphCalls(h).length
  await h.controller.toggleColumn('changes')
  assert.equal(graphCalls(h).length, before + 1)
  assert.equal(graphCalls(h).at(-1).input.cursor, 0)
})

test('TC-012-3 异常：某块响应 hasMore=false 时停止后续请求并按截断结果回写 hasMoreOlder', async () => {
  const answers = endlessWithHeadAnswers()
  const h = harness({ answers })
  await h.controller.loadAll()
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  answers['graph.load'] = (input) => ({ commits: [row(`c${input.cursor}`)], nextCursor: null, revision: 'r' })
  const before = graphCalls(h).length
  await h.controller.toggleColumn('changes')
  assert.equal(graphCalls(h).length, before + 1, '首块响应无更多即停止')
  const state = h.getState()
  assert.equal(state.blocks.length, 1, '窗口收敛到已重拉的块')
  assert.equal(windowStartOf(state.blocks), 200, '块边界保持')
  assert.equal(state.hasMoreOlder, false, '截断回写 hasMoreOlder=false')
  assert.equal(state.loadingKind, null, '忙碌位复位')
})

test('TC-012-2 边界：统计重拉占用忙碌位，期间滚动加载被守卫拒绝', async () => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let armed = false
  const h = harness({
    answers: baseAnswers({
      ...endlessWithHeadAnswers(),
      'graph.load': async (input) => {
        if (armed) {
          await gate
        }
        return { commits: [row(`c${input.cursor}`)], nextCursor: input.cursor + 200, revision: 'r' }
      }
    })
  })
  await h.controller.loadAll()
  for (let i = 0; i < 2; i += 1) {
    await h.controller.loadOlderBlock()
  }
  const before = graphCalls(h).length
  armed = true
  const refetch = h.controller.toggleColumn('changes')
  await flush()
  assert.equal(h.getState().loadingKind, 'statistics', '前置：统计重拉在途')
  await h.controller.loadOlderBlock()
  assert.equal(graphCalls(h).length, before + 1, '仅统计重拉的首个块请求，滚动加载零请求')
  release()
  await refetch
  const state = h.getState()
  assert.deepEqual(state.blocks.map((block) => block.start), [0, 200, 400], '块边界保持')
  assert.equal(state.loadingKind, null, '落地复位忙碌位')
})

test('TC-012-2 附：滚动加载在途时切换变更列不发起统计重拉（避免覆盖并发块）', async () => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let armed = false
  const h = harness({
    answers: baseAnswers({
      ...endlessWithHeadAnswers(),
      'graph.load': async (input) => {
        if (armed && input.cursor === 200) {
          await gate
        }
        return { commits: [row(`c${input.cursor}`)], nextCursor: input.cursor + 200, revision: 'r' }
      }
    })
  })
  await h.controller.loadAll()
  armed = true
  const append = h.controller.loadOlderBlock()
  assert.equal(h.getState().loadingKind, 'older', '前置：追加在途')
  const before = graphCalls(h).length
  await h.controller.toggleColumn('changes')
  assert.equal(h.getState().visibleColumns.changes, true, '可见状态已切换')
  assert.equal(graphCalls(h).length, before, '忙碌位被占用时零统计请求')
  release()
  await append
  const state = h.getState()
  assert.equal(state.loadingKind, null)
  assert.equal(state.blocks.length, 2, '并发追加正常落地')
})

test('TC-012-3 异常：统计重拉失败复位忙碌位、报错并保持窗口原样', async () => {
  const answers = endlessWithHeadAnswers()
  const h = harness({ answers })
  await h.controller.loadAll()
  for (let i = 0; i < 2; i += 1) {
    await h.controller.loadOlderBlock()
  }
  const before = h.getState()
  answers['graph.load'] = new Error('statistics boom')
  await h.controller.toggleColumn('changes')
  const failed = h.getState()
  assert.equal(failed.loadingKind, null, '失败复位忙碌位')
  assert.equal(failed.error.kind, 'readFailed')
  assert.equal(failed.error.detail, 'statistics boom')
  assert.deepEqual(failed.blocks, before.blocks, '失败保持窗口原样')
  assert.equal(failed.visibleColumns.changes, true, '列保持显示')
})

/** Endless history whose HEAD is the first row, so the default selection lands inside the window. */
function endlessWithHeadAnswers() {
  return baseAnswers({
    'repos.scan': { repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head: 'c0', isSubmodule: false }], revision: 'r' },
    graphContext: { branches: [{ name: 'main', sha: 'c0', isHead: true }], tags: [] },
    'graph.load': endlessAnswers()
  })
}

// The refs badge press selects the row (563c77c); the branch-focus highlight is derived from
// branchFilter, so block loads only have to keep the expanded row and the selection.
test('TC-013-1 正常：追加更旧块保留展开行与选中行', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  h.controller.toggleRefsExpand('c0')
  const before = h.getState()
  assert.equal(before.expandedRefsSha, 'c0')
  assert.equal(before.selectedSha, 'c0')
  await h.controller.loadOlderBlock()
  const state = h.getState()
  assert.equal(state.blocks.length, 2, '前置：块已追加')
  assert.equal('highlightSha' in state, false, '定位高亮状态已删除')
  assert.equal('emphasizeLane' in state, false, '泳道强调状态已删除')
  assert.equal(state.expandedRefsSha, 'c0', '展开行保留')
  assert.equal(state.selectedSha, 'c0', '选中行保留')
})

test('TC-013-2 边界：前插与统计重拉同样保留展开行与选中行', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  for (let i = 0; i < 5; i += 1) {
    await h.controller.loadOlderBlock()
  }
  h.controller.toggleRefsExpand('c200')
  assert.equal(windowStartOf(h.getState().blocks), 200, '前置：窗口已裁顶')
  await h.controller.loadNewerBlock()
  const prepended = h.getState()
  assert.equal(prepended.expandedRefsSha, 'c200')
  assert.equal(prepended.selectedSha, 'c0')
  await h.controller.toggleColumn('changes')
  const refetched = h.getState()
  assert.equal(refetched.expandedRefsSha, 'c200')
  assert.equal(refetched.selectedSha, 'c0')
})

test('TC-013-3 异常：切分支与搜索首载清除展开行与选中（聚焦改由 branchFilter 派生）', async () => {
  const h = harness({ answers: endlessWithHeadAnswers() })
  await h.controller.loadAll()
  h.controller.toggleRefsExpand('c0')
  await h.controller.switchBranch('main')
  const branch = h.getState()
  assert.equal(branch.branchFilter, 'main', '聚焦来源是分支筛选')
  assert.equal('highlightSha' in branch, false, '状态里不再写分支锚点高亮')
  assert.equal('emphasizeLane' in branch, false, '泳道强调状态已删除')
  assert.equal(branch.expandedRefsSha, null, '展开行清空')
  h.controller.toggleRefsExpand('c0')
  h.controller.searchInput('')
  await flush()
  const search = h.getState()
  assert.equal(search.expandedRefsSha, null, '搜索重置清空展开行')
  assert.equal(search.selectedSha, null, '搜索重置清空选中')
})

test('TC-008-1 附：搜索输入 300ms 去抖，清空立即重载', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const before = h.api.calls.filter((call) => call.name === 'graph.load').length
  h.controller.searchInput('x')
  assert.equal(h.timers.pendingCount(), 1, '非空输入进入去抖')
  assert.equal(h.api.calls.filter((call) => call.name === 'graph.load').length, before, '去抖期间不发请求')
  h.timers.flush()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const searchCall = h.api.calls.filter((call) => call.name === 'graph.load').at(-1)
  assert.deepEqual(searchCall.input.search, { text: 'x', caseSensitive: false, fields: ['message'] })

  h.controller.searchInput('')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(h.timers.pendingCount(), 0, '清空立即重载，无去抖任务')
})

test('TC-011 普通搜索按字面传递未闭合括号', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.searchInput('[bad')
  h.timers.flush()
  await flush()
  assert.deepEqual(graphCalls(h).at(-1).input.search, { text: '[bad', caseSensitive: false, fields: ['message'] })
  for (const action of ['caseToggle', 'regexToggle', 'cycleLaneTier', 'setWidthPreset', 'resetColWidths']) {
    assert.equal(action in h.controller, false)
  }
})

test('TC-010 正常：布局动作持久化到 storage，启动时按存储恢复', async () => {
  const h = harness({ answers: baseAnswers(), storage: { 'layout.laneTier': 1, 'layout.widthPreset': 'wide' } })
  await h.controller.loadAll()
  assert.equal('laneTier' in h.getState(), false)
  assert.equal('widthPreset' in h.getState(), false)
  await h.controller.setColWidth('refs', 200)
  await h.controller.toggleUpperCollapsed()
  await h.controller.setFileView('list')
  const writes = h.api.storageWrites ?? []
  assert.deepEqual(
    writes.map((write) => write.key),
    ['layout.colWidths', 'layout.upperCollapsed', 'layout.fileView']
  )
  assert.equal(writes.at(-1).value, 'list')
})

test('TC-009-2 图形列自适应只清除该列宽度且不写入密度偏好', async () => {
  const h = harness({ answers: baseAnswers(), storage: { 'layout.colWidths': { graph: 140, refs: 200 } } })
  await h.controller.loadAll()
  assert.deepEqual(h.getState().colWidths, { refs: 200, graph: 140 })
  h.controller.fitColumn('graph')
  assert.deepEqual(h.getState().colWidths, { refs: 200 })
  h.controller.fitColumn('graph')
  const writes = h.api.storageWrites ?? []
  assert.deepEqual(writes.map((write) => write.key), ['layout.colWidths'])
  assert.deepEqual(writes.at(-1).value, { refs: 200 })
})

test('TC-010 异常：storage 读写失败保留内存值并给出偏好提示，不抛到调用方', async () => {
  const h = harness({ answers: baseAnswers() })
  h.api.storageSet = async () => {
    throw new Error('storage down')
  }
  await h.controller.setColWidth('refs', 210)
  assert.equal(h.getState().colWidths.refs, 210, '内存值仍生效')
  assert.equal(h.getState().prefWarning, 'storage down')
})

test('TC-008-1 附：gitChanged 事件按 workspace 匹配后去抖重拉当前页', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const before = h.api.calls.filter((call) => call.name === 'graph.load').length
  h.controller.onGitChanged({ workspaceId: 'other', repoId: 'p' })
  assert.equal(h.timers.pendingCount(), 0, '其他工作区的事件忽略')
  h.controller.onGitChanged({ workspaceId: 'ws-1', repoId: 'p' })
  assert.equal(h.timers.pendingCount(), 1)
  h.timers.flush()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(h.api.calls.filter((call) => call.name === 'graph.load').length, before + 1)
})

test('TC-004-1 正常：点文件请求 file.openDiff（sha/path/staged 透传），保留行高亮且清空错误', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.openFileDiff('h1', 'a.txt', false)
  const call = h.api.calls.filter((item) => item.name === 'file.openDiff').at(-1)
  assert.deepEqual(call.input, { workspaceId: 'ws-1', repoKey: '', sha: 'h1', path: 'a.txt', staged: false })
  assert.equal(h.getState().selectedFile, 'a.txt', '保留选中高亮')
  assert.equal(h.getState().openError, null)
})

test('TC-004-2 边界：WIP 文件行按已暂存优先携带 staged 标记', async () => {
  const h = harness({
    answers: baseAnswers({
      'wip.status': {
        files: [
          { path: 'staged.txt', staged: 'M', unstaged: null, untracked: false },
          { path: 'unstaged.txt', staged: null, unstaged: 'M', untracked: false }
        ],
        summary: { add: 0, mod: 2, del: 0 }
      }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP')
  const files = h.getState().files.files
  assert.equal(files.find((file) => file.path === 'staged.txt').staged, true, '已暂存非空 → staged')
  assert.equal(files.find((file) => file.path === 'unstaged.txt').staged, false, '仅未暂存 → unstaged')
})

test('TC-004-3 异常：宿主拒绝时写 openError，下一次点击清空', async () => {
  const answers = baseAnswers({ 'file.openDiff': new Error('action_failed: not part of commit') })
  const h = harness({ answers })
  await h.controller.loadAll()
  await h.controller.openFileDiff('h1', 'a.txt', false)
  assert.equal(h.getState().openError, 'action_failed: not part of commit')
  answers['file.openDiff'] = { opened: true }
  await h.controller.openFileDiff('h1', 'a.txt', false)
  assert.equal(h.getState().openError, null)
})

test('TC-004-3 异常：过期点击的失败不写到新选中行的错误提示', async () => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const h = harness({
    answers: baseAnswers({
      'file.openDiff': async () => {
        await gate
        throw new Error('stale failure')
      }
    })
  })
  await h.controller.loadAll()
  const pending = h.controller.openFileDiff('h1', 'a.txt', false)
  await h.controller.selectRow('h2')
  release()
  await pending
  assert.equal(h.getState().selectedSha, 'h2')
  assert.equal(h.getState().openError, null, '过期失败不污染当前行')
})

test('TC-009-3 异常：过期响应（已切换选中行）丢弃，不覆盖当前下区', async () => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  // The gate arms only after the initial load, so the default selection is not delayed
  let gateArmed = false
  const h = harness({
    answers: baseAnswers({
      'graph.load': {
        commits: [
          { sha: 'h1', parents: [], refs: ['main'], message: 'first', author: 'A', email: 'a@e', date: '2026-11-01T10:00:00+08:00', statistics: { files: 1, insertions: 1, deletions: 0 } },
          { sha: 'h2', parents: ['h1'], refs: [], message: 'second', author: 'A', email: 'a@e', date: '2026-11-01T09:00:00+08:00', statistics: { files: 1, insertions: 1, deletions: 0 } }
        ],
        nextCursor: null,
        revision: 'r'
      },
      'commit.files': async (input) => {
        if (input.sha === 'h1' && gateArmed) {
          await gate
          return { files: [{ path: 'stale', status: 'M', add: 0, del: 0 }], summary: { add: 0, mod: 0, del: 0 } }
        }
        return { files: [{ path: 'fresh', status: 'M', add: 0, del: 0 }], summary: { add: 0, mod: 0, del: 0 } }
      }
    })
  })
  await h.controller.loadAll()
  gateArmed = true
  const stale = h.controller.selectRow('h1')
  await h.controller.selectRow('h2')
  release()
  await stale
  assert.equal(h.getState().selectedSha, 'h2')
  assert.equal(h.getState().files.files.some((file) => file.path === 'stale'), false, '过期响应不落盘')
})

test('TC-011 附带：主题事件写入状态', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.setTheme('light')
  assert.equal(h.getState().theme, 'light')
})

test('TC-008 附带：shaPress 揭示全 SHA', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.shaPress('h1')
  assert.equal(h.getState().revealedSha, 'h1')
})

// ---- DP-20261130-03 (REQ-004 / REQ-005): column visibility drives the graph.load flag and reload ----

test('TC-005-1 正常：变更列默认隐藏时 graph.load 不带 includeStatistics；恢复为显示时带上', async () => {
  const hidden = harness({ answers: baseAnswers() })
  await hidden.controller.loadAll()
  const hiddenCall = hidden.api.calls.filter((call) => call.name === 'graph.load').at(-1)
  assert.equal('includeStatistics' in hiddenCall.input, false, '隐藏时不请求统计')

  const shown = harness({ answers: baseAnswers(), storage: { 'layout.visibleColumns': { changes: true } } })
  await shown.controller.loadAll()
  assert.equal(shown.getState().visibleColumns.changes, true, '启动恢复显示状态')
  const shownCall = shown.api.calls.filter((call) => call.name === 'graph.load').at(-1)
  assert.equal(shownCall.input.includeStatistics, true)
})

test('TC-004-1 正常：显示变更列持久化并重载当前页（统计随显示请求）', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const before = h.api.calls.filter((call) => call.name === 'graph.load').length
  await h.controller.toggleColumn('changes')
  assert.equal(h.getState().visibleColumns.changes, true)
  const write = (h.api.storageWrites ?? []).at(-1)
  assert.equal(write.key, 'layout.visibleColumns')
  assert.deepEqual(write.value, { author: true, datetime: true, sha: true, changes: true })
  const shownCall = h.api.calls.filter((call) => call.name === 'graph.load').at(-1)
  assert.equal(shownCall.input.includeStatistics, true, '显示后按统计请求')
  assert.equal(h.api.calls.filter((call) => call.name === 'graph.load').length, before + 1, '显示即重载当前页')
})

test('TC-004-2 边界：隐藏变更列只重渲染，不发 graph.load（已有统计随行保留）', async () => {
  const h = harness({ answers: baseAnswers(), storage: { 'layout.visibleColumns': { changes: true } } })
  await h.controller.loadAll()
  const before = h.api.calls.filter((call) => call.name === 'graph.load').length
  await h.controller.toggleColumn('changes')
  assert.equal(h.getState().visibleColumns.changes, false)
  assert.equal((h.api.storageWrites ?? []).at(-1).key, 'layout.visibleColumns', '隐藏仍持久化')
  assert.equal(h.api.calls.filter((call) => call.name === 'graph.load').length, before, '隐藏不触发请求')
})

test('TC-004-4 边界：显示变更列的重载保留选中行与变更区', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.rowPress('h1')
  const seq = h.getState().selectSeq
  await h.controller.toggleColumn('changes')
  assert.equal(h.getState().selectedSha, 'h1', '换页式重载会清选中，这里必须保留')
  assert.equal(h.getState().selectSeq, seq, '不得重跑选择流程')
})

test('TC-004-3 异常：未知列 id 的 toggleColumn 不持久化也不重载', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const before = h.api.calls.filter((call) => call.name === 'graph.load').length
  const writesBefore = (h.api.storageWrites ?? []).length
  await h.controller.toggleColumn('message')
  assert.equal(h.api.calls.filter((call) => call.name === 'graph.load').length, before)
  assert.equal((h.api.storageWrites ?? []).length, writesBefore)
})

// ---- DP-20261130-03 (REQ-007): the sha notice lifecycle ----
// REQ-008 (clipboard probe) is out of scope by D-005: the plugin partition denies the async
// clipboard API, so shaPress keeps the manual-copy notice only (TC-009 is not applicable).

test('TC-007 提示条：shaPress 揭示完整 SHA，dismissShaReveal 清空提示', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.shaPress('h1')
  assert.equal(h.getState().revealedSha, 'h1')
  h.controller.dismissShaReveal()
  assert.equal(h.getState().revealedSha, null)
  h.controller.dismissShaReveal()
  assert.equal(h.getState().revealedSha, null, '无提示时关闭不改变状态')
})

// ---- DP-20261130-03 (REQ-002): handle double press fits the left column without the pairing state ----

test('TC-002-4 正常：fitColumn 无覆盖时按内容自适应并持久化（datetime 16 字符 → 144）', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.fitColumn('datetime')
  assert.equal(h.getState().colWidths.datetime, 16 * 8 + 16, '16 字符 × CHAR_PX + padding')
  assert.deepEqual((h.api.storageWrites ?? []).at(-1), { key: 'layout.colWidths', value: { datetime: 144 } })
})

test('TC-002-5 边界：fitColumn 已有覆盖时还原预设宽度（删除覆盖并持久化）', async () => {
  const h = harness({ answers: baseAnswers(), storage: { 'layout.colWidths': { author: 120 } } })
  await h.controller.loadAll()
  assert.equal(h.getState().colWidths.author, 120, '启动恢复覆盖宽度')
  h.controller.fitColumn('author')
  assert.equal(h.getState().colWidths.author, undefined, '二次按压删除覆盖')
  assert.deepEqual((h.api.storageWrites ?? []).at(-1), { key: 'layout.colWidths', value: {} })
})

test('TC-004-1 正常：fitColumn refs 计入当前页最大图标宽', async () => {
  const h = harness({
    answers: baseAnswers({
      graphContext: {
        branches: [{ name: 'main', sha: 'h1', isHead: true, pushed: true, worktree: true }],
        tags: []
      }
    })
  })
  await h.controller.loadAll()
  h.controller.fitColumn('refs')
  assert.equal(h.getState().colWidths.refs, 4 * 8 + 16 + 3 * 12 + 2 * 3, 'main 文本 + 三枚图标宽度')
})

test('TC-002-6 异常：手柄 fit 不写列名配对状态，随后单次列名按压不触发自适应', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.fitColumn('sha')
  const fitted = h.getState().colWidths.sha
  assert.equal(fitted, 2 * 8 + 16, "短 SHA 'h1' 自适应到内容宽")
  const writes = (h.api.storageWrites ?? []).length
  h.controller.colFitPress('sha')
  assert.equal(h.getState().colWidths.sha, fitted, '单次列名按压只记录配对，不触发第二次自适应')
  assert.equal((h.api.storageWrites ?? []).length, writes)
})

// ---- DP-20261130-05 (REQ-001~REQ-007): the panel follows the focused workspace ----

test('TC-201-1 正常：切换工作区自动跟随并重载新工作区的根仓库', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId, 'ws-1')
  const before = h.api.calls.length
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  const state = h.getState()
  assert.equal(state.workspaceId, 'ws-2')
  assert.equal(state.repoKey, '')
  assert.deepEqual(state.commits.map((commit) => commit.sha), ['commit-ws-2'])
  assert.equal(state.selectedSha, 'commit-ws-2', '默认选中新工作区的 HEAD 行')
  assert.deepEqual(state.files.files.map((file) => file.path), ['ws-2.txt'], '下区来自新工作区')
  const switched = h.api.calls.slice(before)
  assert.deepEqual(
    switched.map((call) => call.name).slice(0, 5),
    ['workspace.location', 'ping', 'repos.scan', 'graph.load', 'wip.status'],
    '切换后从工作区路径与能力探针开始重载'
  )
  for (const call of switched.filter((item) => item.name !== 'workspace.location')) {
    assert.equal(call.input.workspaceId, 'ws-2', `${call.name} 一律带新工作区`)
  }
  assert.deepEqual(switched.find((item) => item.name === 'workspace.location').input, {}, '路径由 worker 自行解析，不带面板侧 id')
})

test('TC-201-2 边界：新工作区无根仓时选中第一条仓库', async () => {
  let context = contextOf('ws-1')
  const h = harness({
    readContext: () => context,
    answers: baseAnswers({
      ...workspaceAnswers(),
      'repos.scan': (input) => ({
        repos: [{ key: 'sub', name: `sub-${input.workspaceId}`, relPath: 'sub', branch: 'main', head: `commit-${input.workspaceId}`, isSubmodule: false }],
        revision: 'r'
      })
    })
  })
  await h.controller.loadAll()
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  assert.equal(h.getState().repoKey, 'sub')
  assert.deepEqual(h.getState().commits.map((commit) => commit.sha), ['commit-ws-2'])
})

test('TC-201-3 异常：切换后扫描失败进入 readFailed 且旧提交已清空', async () => {
  let context = contextOf('ws-1')
  const h = harness({
    readContext: () => context,
    answers: baseAnswers({
      ...workspaceAnswers(),
      'repos.scan': (input) => {
        if (input.workspaceId === 'ws-2') {
          throw Object.assign(new Error('action_failed: not a git repository'), { code: 'action_failed' })
        }
        return { repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head: 'commit-ws-1', isSubmodule: false }], revision: 'r' }
      }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().commits.length, 1, '前置：旧工作区已就绪')
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  const state = h.getState()
  assert.equal(state.error.kind, 'readFailed')
  assert.equal(state.error.detail, 'action_failed: not a git repository')
  assert.deepEqual(state.commits, [], '旧提交不残留')
  assert.equal(state.selectedSha, null)
})

test('TC-202-1 正常：同一工作区的事件（终端变动/订阅重放）零请求且状态对象不变', async () => {
  const h = harness({ readContext: contextOf('ws-1', { displayName: 'Main' }), answers: baseAnswers() })
  await h.controller.loadAll()
  const before = h.getState()
  const calls = h.api.calls.length
  h.controller.onWorkspaceChanged({ context: contextOf('ws-1', { displayName: 'Main', terminals: [{ id: 't1' }] }) })
  await flush()
  h.controller.onWorkspaceChanged({ context: contextOf('ws-1', { displayName: 'Main', terminals: [{ id: 't2' }] }) })
  await flush()
  assert.equal(h.api.calls.length, calls, '同工作区事件零请求')
  assert.equal(h.getState(), before, '状态对象引用不变（零动作）')
})

test('TC-202-2 边界：无 workspaceId 的上下文只在分支或显示名变化时视为切换', async () => {
  const h = harness({ readContext: { branch: 'main', displayName: 'Main' }, answers: baseAnswers() })
  await h.controller.loadAll()
  assert.equal(h.getState().folderWorkspace, true, '前置：无 id 的上下文按文件夹项目工作区处理')
  const calls = h.api.calls.length
  const dispatches = h.dispatches.length
  h.controller.onWorkspaceChanged({ context: { branch: 'main', displayName: 'Main', terminals: [{ id: 't1' }] } })
  await flush()
  assert.equal(h.dispatches.length, dispatches, '同分支同显示名 → 零动作')
  h.controller.onWorkspaceChanged({ context: { branch: 'main', displayName: 'Renamed' } })
  await flush()
  assert.ok(h.dispatches.length > dispatches, '显示名变化 → 视为切换')
  assert.deepEqual(
    h.api.calls.slice(calls).map((call) => call.name),
    ['workspace.location'],
    '无 id 的上下文只读取路径，不发 git 请求'
  )
})

test('TC-202-3 异常：空载荷按无上下文处理且不抛错', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const calls = h.api.calls.length
  assert.doesNotThrow(() => h.controller.onWorkspaceChanged({}))
  await flush()
  const state = h.getState()
  assert.equal(h.api.calls.length, calls, '零请求')
  assert.equal(state.error.kind, 'noContext')
  assert.equal(state.workspaceId, null)
  assert.deepEqual(state.commits, [])
})

test('TC-203-1 正常：切到文件夹工作区显示空态且不发 git 请求', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  const calls = h.api.calls.length
  context = contextOf('folder:ws-2', { displayName: 'notes' })
  h.controller.onWorkspaceChanged({ context })
  await flush()
  const state = h.getState()
  assert.equal(state.folderWorkspace, true)
  assert.equal(state.workspaceId, 'folder:ws-2')
  assert.equal(state.repoKey, null)
  assert.deepEqual(state.repos, [])
  assert.deepEqual(state.commits, [])
  assert.equal(state.loading, false)
  assert.equal(state.remoteUrl, null, '切换清空旧工作区远端')
  const switched = h.api.calls.slice(calls)
  assert.deepEqual(switched.map((call) => call.name), ['workspace.targets', 'workspace.location'], '文件夹工作区查询绑定与路径，不发 git 请求')
  assert.deepEqual(switched[1].input, {}, '路径由 worker 自行解析，不带面板侧 id')
  assert.equal(state.workspacePath, '/ws/focused', '文件夹工作区同样显示路径')
})

test('TC-203-2 边界：首次加载即文件夹工作区得到同一空态并保留 workspaceId', async () => {
  const h = harness({ readContext: contextOf('folder:ws-1', { displayName: 'notes' }), answers: baseAnswers() })
  await h.controller.loadAll()
  const state = h.getState()
  assert.equal(state.folderWorkspace, true)
  assert.equal(state.workspaceId, 'folder:ws-1')
  assert.equal(state.repoKey, null)
  assert.equal(state.loading, false)
  assert.deepEqual(h.api.calls.map((call) => call.name), ['workspace.targets', 'workspace.location'], '查询绑定与路径，不发 git 请求')
  assert.deepEqual(h.api.calls[1].input, {}, '路径由 worker 自行解析，不带面板侧 id')
  assert.equal(state.workspacePath, '/ws/focused')
})

test('TC-203-3 异常：文件夹态切回 Git 工作区恢复加载并清空空态', async () => {
  let context = contextOf('folder:ws-2', { displayName: 'notes' })
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  assert.equal(h.getState().folderWorkspace, true)
  context = contextOf('ws-3')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  const state = h.getState()
  assert.equal(state.folderWorkspace, false)
  assert.equal(state.error, null)
  assert.equal(state.workspaceId, 'ws-3')
  assert.deepEqual(state.commits.map((commit) => commit.sha), ['commit-ws-3'])
})

test('TC-203-4 边界：已加载 Git 工作区后仅靠刷新进入文件夹工作区，旧会话数据全部清空', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  assert.equal(h.getState().repoKey, '', '前置：旧工作区已加载根仓库')
  assert.equal(h.getState().selectedSha, 'commit-ws-1', '前置：旧工作区已选中行')
  assert.equal(h.getState().files.status, 'ready', '前置：旧下区已就绪')
  const calls = h.api.calls.length
  // Toolbar refresh (App.tsx reload): no switch event was received, the context is already a folder
  context = contextOf('folder:ws-2', { displayName: 'notes' })
  await h.controller.loadAll()
  const state = h.getState()
  assert.equal(state.folderWorkspace, true)
  assert.equal(state.workspaceId, 'folder:ws-2')
  assert.deepEqual(state.repos, [])
  assert.equal(state.repoKey, null)
  assert.deepEqual(state.commits, [])
  assert.equal(state.selectedSha, null)
  assert.equal(state.files.status, 'idle')
  assert.deepEqual(state.files.files, [])
  const switched = h.api.calls.slice(calls)
  assert.deepEqual(switched.map((call) => call.name), ['workspace.targets', 'workspace.location'], '文件夹工作区不发 git 请求')
  assert.equal(state.workspacePath, '/ws/focused')
  assert.equal(state.remoteUrl, null, '旧工作区远端不残留')
})

test('TC-203-5 正常：帧上下文缺 workspaceId（文件夹项目工作区）显示文件夹空态并显示路径', async () => {
  const h = harness({
    readContext: { branch: null, displayName: 'project', terminals: [] },
    answers: baseAnswers()
  })
  await h.controller.loadAll()
  const state = h.getState()
  assert.equal(state.folderWorkspace, true, '无帧 id 的上下文按文件夹项目工作区处理')
  assert.equal(state.workspaceId, null, '帧投影剥离了路径型 raw id')
  assert.equal(state.repoKey, null)
  assert.deepEqual(state.repos, [])
  assert.deepEqual(state.commits, [])
  assert.equal(state.loading, false)
  assert.equal(state.workspacePath, '/ws/focused', '路径由 worker 自行解析')
  assert.deepEqual(h.api.calls.map((call) => call.name), ['workspace.location'], '只读取路径，不发 ping/git 请求')
  assert.deepEqual(h.api.calls[0].input, {})
})

test('TC-203-6 边界：刷新进入无 id 的文件夹项目工作区，旧会话与远端清空', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  assert.equal(h.getState().repoKey, '', '前置：旧工作区已加载根仓库')
  assert.equal(h.getState().files.status, 'ready', '前置：旧下区已就绪')
  const calls = h.api.calls.length
  context = { branch: null, displayName: 'project' }
  await h.controller.loadAll()
  const state = h.getState()
  assert.equal(state.folderWorkspace, true)
  assert.equal(state.workspaceId, null)
  assert.equal(state.repoKey, null)
  assert.deepEqual(state.repos, [])
  assert.deepEqual(state.commits, [])
  assert.equal(state.selectedSha, null)
  assert.equal(state.files.status, 'idle')
  assert.equal(state.remoteUrl, null, '旧远端不残留')
  assert.equal(state.workspacePath, '/ws/focused', '重置后仍写入路径')
  assert.deepEqual(h.api.calls.slice(calls).map((call) => call.name), ['workspace.location'])
})

test('TC-204-1 正常：切换后搜索、筛选、选中行与下区一并重置', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  // A branch anchor clears the session by itself (TC-014-1), so the search precondition is set
  // after the switch; the assertion below still proves the workspace switch clears it.
  await h.controller.switchBranch('feature')
  assert.equal(h.getState().branchFilter, 'feature', '前置：分支筛选已存在')
  assert.equal(h.getState().files.status, 'ready', '前置：下区已就绪')
  h.controller.searchInput('commit-ws-1')
  h.timers.flush()
  await flush()
  assert.equal(h.getState().search, 'commit-ws-1', '前置：搜索词已存在')
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  const state = h.getState()
  assert.equal(state.search, '')
  assert.equal(state.branchFilter, 'HEAD')
  assert.equal('refs' in graphCalls(h).at(-1).input, false)
  assert.equal(state.selectedSha, 'commit-ws-2', '选中行落到新工作区默认行')
  assert.deepEqual(state.files.files.map((file) => file.path), ['ws-2.txt'], '旧文件列表不再出现')
})

test('TC-204-4 边界：切换清掉已排队的搜索与 git 变更防抖，不打扰新工作区默认选中', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  h.controller.searchInput('commit-ws-1')
  h.controller.onGitChanged({ workspaceId: 'ws-1', repoId: 'p' })
  assert.equal(h.timers.pendingCount(), 2, '前置：搜索与 git 变更两类防抖都在排队')
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  assert.equal(h.timers.pendingCount(), 0, '切换即清理待触发计时器（搜索与 git 变更）')
  await flush()
  const calls = h.api.calls.length
  h.timers.flush()
  await flush()
  const state = h.getState()
  assert.equal(h.api.calls.length, calls, '被清理的防抖不再对新工作区发请求')
  assert.equal(state.selectedSha, 'commit-ws-2', '新工作区默认选中保留（过期搜索不得 clearSelection）')
  assert.deepEqual(state.files.files.map((file) => file.path), ['ws-2.txt'], '下区仍来自新工作区')
})

test('TC-206-1 正常：切换中旧工作区的首屏响应不写入新工作区', async () => {
  let releaseA
  const gateA = new Promise((resolve) => {
    releaseA = resolve
  })
  let context = contextOf('ws-1')
  const h = harness({
    readContext: () => context,
    answers: baseAnswers({
      ...workspaceAnswers(),
      'graph.load': async (input) => {
        if (input.workspaceId === 'ws-2') {
          await gateA
        }
        return {
          commits: [{ sha: `commit-${input.workspaceId}`, parents: [], refs: [], message: 'm', author: 'A', email: 'a', date: '', statistics: null }],
          nextCursor: null,
          revision: 'r'
        }
      }
    })
  })
  await h.controller.loadAll()
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  context = contextOf('ws-3')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  releaseA()
  await flush()
  const state = h.getState()
  assert.equal(state.workspaceId, 'ws-3')
  assert.deepEqual(state.commits.map((commit) => commit.sha), ['commit-ws-3'], 'A 的过期响应被丢弃')
  assert.equal(state.selectedSha, 'commit-ws-3')
  assert.deepEqual(state.files.files.map((file) => file.path), ['ws-3.txt'])
})

test('TC-206-2 边界：旧首载的 finally 不清掉新加载的 loading 标志', async () => {
  let releaseA
  const gateA = new Promise((resolve) => {
    releaseA = resolve
  })
  let releaseB
  const gateB = new Promise((resolve) => {
    releaseB = resolve
  })
  let reads = 0
  const h = harness({
    readContext: async () => {
      reads += 1
      if (reads === 1) {
        await gateA
        return contextOf('ws-1')
      }
      return contextOf('ws-2')
    },
    answers: baseAnswers({
      ...workspaceAnswers(),
      ping: async (input) => {
        if (input.workspaceId === 'ws-2') {
          await gateB
        }
        return { ok: true }
      }
    })
  })
  const first = h.controller.loadAll()
  await flush()
  assert.equal(h.getState().loading, true, '前置：首载进行中')
  h.controller.onWorkspaceChanged({ context: contextOf('ws-2') })
  await flush()
  releaseA()
  await first
  await flush()
  assert.equal(h.getState().loading, true, '旧流程的 finally 不得清掉新加载的 loading')
  releaseB()
  await flush()
  assert.equal(h.getState().loading, false)
  assert.equal(h.getState().workspaceId, 'ws-2')
  assert.deepEqual(h.getState().commits.map((commit) => commit.sha), ['commit-ws-2'])
})

test('TC-206-3 异常：切换前发起的追加响应不覆盖切换后的提交列表', async () => {
  let releasePage
  const gatePage = new Promise((resolve) => {
    releasePage = resolve
  })
  let context = contextOf('ws-1')
  let pageRequested = false
  const h = harness({
    readContext: () => context,
    answers: baseAnswers({
      ...workspaceAnswers(),
      'graph.load': async (input) => {
        if (pageRequested && input.cursor === 200) {
          await gatePage
          return { commits: [row('stale-page')], nextCursor: 400, revision: 'r' }
        }
        return {
          commits: [{ sha: `commit-${input.workspaceId}`, parents: [], refs: [], message: 'm', author: 'A', email: 'a', date: '', statistics: null }],
          nextCursor: input.workspaceId === 'ws-1' ? 200 : 100,
          revision: 'r'
        }
      }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().hasMoreOlder, true, '前置：首块之后还有更旧数据')
  pageRequested = true
  const page = h.controller.loadOlderBlock()
  await flush()
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  releasePage()
  await page
  await flush()
  const state = h.getState()
  assert.equal(state.workspaceId, 'ws-2')
  assert.deepEqual(state.commits.map((commit) => commit.sha), ['commit-ws-2'], '过期追加不覆盖提交列表')
  assert.equal(state.blocks.length, 1, '旧窗口块不残留')
  assert.equal(state.hasMoreOlder, true, '更旧可用来自新工作区')
  assert.equal(state.loadingKind, null, '加载方向不滞留')
})

test('TC-206-4 边界：切换后旧 commit.files 返回不覆盖新工作区文件列表（两工作区同一 HEAD）', async () => {
  let releaseA
  const gateA = new Promise((resolve) => {
    releaseA = resolve
  })
  let context = contextOf('ws-1')
  const h = harness({
    readContext: () => context,
    answers: sharedHeadAnswers({
      // Only the old workspace's commit.files is held by the gate; the new one answers at once
      'commit.files': async (input) => {
        if (input.workspaceId === 'ws-1') {
          await gateA
          return { files: [{ path: 'stale-ws-1.txt', status: 'M', add: 0, del: 0 }], summary: { add: 0, mod: 0, del: 0 } }
        }
        return { files: [{ path: 'ws-2.txt', status: 'M', add: 0, del: 0 }], summary: { add: 0, mod: 0, del: 0 } }
      }
    })
  })
  const first = h.controller.loadAll()
  await flush()
  assert.equal(h.getState().selectedSha, 'shared-sha', '前置：旧工作区已选中同一 SHA，文件请求在飞')
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  releaseA()
  await first
  await flush()
  const state = h.getState()
  assert.equal(state.workspaceId, 'ws-2')
  assert.equal(state.selectedSha, 'shared-sha', '新工作区默认选中同一 SHA')
  assert.deepEqual(state.files.files.map((file) => file.path), ['ws-2.txt'], '旧响应不覆盖新工作区文件列表')
})

test('TC-206-5 异常：切换后旧 file.openDiff 失败不写入新工作区 openError', async () => {
  let releaseA
  const gateA = new Promise((resolve) => {
    releaseA = resolve
  })
  let context = contextOf('ws-1')
  const h = harness({
    readContext: () => context,
    answers: sharedHeadAnswers({
      'file.openDiff': async () => {
        await gateA
        throw new Error('stale failure from ws-1')
      }
    })
  })
  await h.controller.loadAll()
  const pending = h.controller.openFileDiff('shared-sha', 'stale.txt', false)
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  releaseA()
  await pending
  await flush()
  const state = h.getState()
  assert.equal(state.workspaceId, 'ws-2')
  assert.equal(state.selectedSha, 'shared-sha', '新工作区默认选中同一 SHA')
  assert.equal(state.openError, null, '旧失败提示不画到新工作区')
})

test('TC-207-1 正常：无聚焦工作区清空数据并提示 noContext', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  assert.equal(h.getState().commits.length, 1, '前置：已加载一个工作区')
  const calls = h.api.calls.length
  h.controller.onWorkspaceChanged({ context: null })
  await flush()
  const state = h.getState()
  assert.equal(h.api.calls.length, calls, '零请求')
  assert.equal(state.error.kind, 'noContext')
  assert.equal(state.workspaceId, null)
  assert.equal(state.repoKey, null)
  assert.deepEqual(state.commits, [])
  assert.deepEqual(state.repos, [])
})

test('TC-207-2 边界：重复的空上下文事件不再派发动作', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.onWorkspaceChanged({ context: null })
  const afterFirst = h.getState()
  const dispatches = h.dispatches.length
  h.controller.onWorkspaceChanged({ context: null })
  await flush()
  assert.equal(h.getState(), afterFirst, '状态对象引用不变')
  assert.equal(h.dispatches.length, dispatches, '零动作')
})

test('TC-207-3 异常：空上下文后切回 Git 工作区清掉提示并正常加载', async () => {
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers(workspaceAnswers()) })
  await h.controller.loadAll()
  h.controller.onWorkspaceChanged({ context: null })
  await flush()
  assert.equal(h.getState().error.kind, 'noContext')
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  const state = h.getState()
  assert.equal(state.error, null)
  assert.equal(state.workspaceId, 'ws-2')
  assert.deepEqual(state.commits.map((commit) => commit.sha), ['commit-ws-2'])
})

// ---- DP-20261201-01 (REQ-001 / REQ-004 / REQ-005 / REQ-006 / REQ-007): footer path and remote ----

test('TC-001-1 正常：loadAll 请求工作区路径并写入状态', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const call = h.api.calls.find((item) => item.name === 'workspace.location')
  assert.deepEqual(call.input, {}, '路径由 worker 自行解析，不带面板侧 id')
  assert.equal(h.getState().workspacePath, '/ws/focused')
})

test('TC-001-3 异常：路径请求失败令 workspacePath 为 null 且不阻断图数据加载', async () => {
  const h = harness({ answers: baseAnswers({ 'workspace.location': new Error('workspace.list failed') }) })
  await h.controller.loadAll()
  const state = h.getState()
  assert.equal(state.workspacePath, null)
  assert.equal(state.error, null, '展示元数据失败不进入错误态')
  assert.equal(state.commits.length, 1)
  assert.equal(state.selectedSha, 'h1', '默认选中照常完成')
  assert.equal(state.files.status, 'ready')
})

test('TC-004-1 正常：仓库加载后按 key 请求远端并写入 origin 地址', async () => {
  const h = harness({
    answers: baseAnswers({
      'repo.remote': {
        remotes: [
          { name: 'upstream', url: 'git@example.com:team/up.git' },
          { name: 'origin', url: 'git@example.com:me/fork.git' }
        ]
      }
    })
  })
  await h.controller.loadAll()
  const call = h.api.calls.find((item) => item.name === 'repo.remote')
  assert.deepEqual(call.input, { workspaceId: 'ws-1', repoKey: '' })
  assert.equal(h.getState().remoteUrl, 'git@example.com:me/fork.git', 'origin 优先')
  assert.equal(h.getState().remoteRepoKey, '')
})

test('TC-004-2 边界：切分支不重复请求 repo.remote，工具栏刷新（再次 loadAll）重新请求', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const before = h.api.calls.filter((item) => item.name === 'repo.remote').length
  assert.equal(before, 1, '前置：仓库首次选中取一次远端')
  await h.controller.switchBranch('main')
  assert.equal(h.api.calls.filter((item) => item.name === 'repo.remote').length, before, '分支切换与远端无关')
  // The toolbar refresh is the manual path to a changed remote config (plan §6.3.3 refresh table)
  await h.controller.loadAll()
  assert.equal(h.api.calls.filter((item) => item.name === 'repo.remote').length, before + 1, '刷新重新读取远端')
})

test('TC-004-3 异常：repo.remote 失败令 remoteUrl 为 null 且图数据仍就绪', async () => {
  const h = harness({ answers: baseAnswers({ 'repo.remote': new Error('git.remotes failed') }) })
  await h.controller.loadAll()
  const state = h.getState()
  assert.equal(state.remoteUrl, null)
  assert.equal(state.remoteRepoKey, '', '失败也记录仓库键，避免重复请求')
  assert.equal(state.error, null)
  assert.equal(state.commits.length, 1)
  assert.equal(state.selectedSha, 'h1')
})

test('TC-006-2 边界：文件夹工作区不请求 repo.remote', async () => {
  const h = harness({ readContext: contextOf('folder:notes'), answers: baseAnswers() })
  await h.controller.loadAll()
  assert.equal(h.getState().folderWorkspace, true)
  assert.equal(h.api.calls.some((item) => item.name === 'repo.remote'), false)
  assert.equal(h.getState().remoteUrl, null)
})

test('TC-008-1 正常：切换工作区先清空旧路径与远端，再由新工作区重新载入', async () => {
  let context = contextOf('ws-1')
  const h = harness({
    readContext: () => context,
    answers: baseAnswers({ 'workspace.location': () => ({ path: `/ws/${context.workspaceId}` }) })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().workspacePath, '/ws/ws-1', '前置：旧路径已载入')
  assert.equal(h.getState().remoteUrl, 'git@ws-1', '前置：旧远端已载入')
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  const state = h.getState()
  assert.equal(state.workspacePath, '/ws/ws-2', '新工作区路径')
  assert.equal(state.remoteUrl, 'git@ws-2', '新工作区远端')
  assert.equal(state.remoteRepoKey, '')
  assert.equal(
    h.api.calls.filter((item) => item.name === 'repo.remote' && item.input.workspaceId === 'ws-2').length,
    1,
    '新工作区重新取远端'
  )
})

test('TC-008-2 边界：切换仓库保持路径并更新远端', async () => {
  const h = harness({
    answers: baseAnswers({
      'graph.load': { commits: [row('h2'), row('h1')], nextCursor: null },
      'repos.scan': {
        repos: [
          { key: '', name: 'root', relPath: '', branch: 'main', head: 'h1', isSubmodule: false },
          { key: 'sub', name: 'sub', relPath: 'sub', branch: 'main', head: 'h2', isSubmodule: false }
        ],
        revision: 'r'
      },
      'repo.remote': (input) => ({
        remotes: [{ name: 'origin', url: `git@${input.repoKey === '' ? 'root' : input.repoKey}` }]
      })
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().remoteUrl, 'git@root')
  await h.controller.switchRepo('sub')
  const state = h.getState()
  assert.equal(state.workspacePath, '/ws/focused', '路径不随仓库切换变化')
  assert.equal(state.remoteUrl, 'git@sub')
  assert.equal(state.remoteRepoKey, 'sub')
})

test('TC-008-3 异常：旧工作区迟到的远端响应不覆盖新工作区', async () => {
  let releaseRemote
  const gateRemote = new Promise((resolve) => {
    releaseRemote = resolve
  })
  let context = contextOf('ws-1')
  const h = harness({
    readContext: () => context,
    answers: baseAnswers({
      'repo.remote': async (input) => {
        if (input.workspaceId === 'ws-1') {
          await gateRemote
          return { remotes: [{ name: 'origin', url: 'git@stale' }] }
        }
        return { remotes: [{ name: 'origin', url: `git@${input.workspaceId}` }] }
      }
    })
  })
  const first = h.controller.loadAll()
  await flush()
  assert.equal(h.getState().selectedSha, 'h1', '前置：旧工作区页面与默认选中已就绪')
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  releaseRemote()
  await first
  await flush()
  const state = h.getState()
  assert.equal(state.workspaceId, 'ws-2')
  assert.equal(state.remoteUrl, 'git@ws-2', '旧远端响应被代次丢弃')
  assert.equal(state.remoteRepoKey, '')
})


// ---- DP-20261201-11 (REQ-002..005 / REQ-016): repository and branch write actions ----

/** The action requests a harness recorded, in order. */
function actionCalls(h, name) {
  return h.api.calls.filter((call) => call.name === name)
}

test('TC-004-1 正常：根仓库 fetch 发出 repo.fetch，成功后刷新并置成功提示', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const outcome = await h.controller.fetchRepo()
  assert.deepEqual(outcome, { ok: true, error: '' })
  assert.deepEqual(actionCalls(h, 'repo.fetch').map((call) => call.input), [{ workspaceId: 'ws-1', repoKey: '' }])
  const state = h.getState()
  assert.equal(state.actionBusy, false, '动作结束复位忙碌')
  assert.deepEqual(state.actionNotice, { tone: 'accent', text: 'Fetched.' })
  assert.equal(h.api.calls.filter((call) => call.name === 'repos.scan').length, 2, '成功后重新加载面板')
})

test('TC-004-1 正常：根仓库 pull 同样发出请求、刷新并提示', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const outcome = await h.controller.pullRepo()
  assert.deepEqual(outcome, { ok: true, error: '' })
  assert.deepEqual(actionCalls(h, 'repo.pull').map((call) => call.input), [{ workspaceId: 'ws-1', repoKey: '' }])
  assert.deepEqual(h.getState().actionNotice, { tone: 'accent', text: 'Pulled.' })
  assert.equal(h.api.calls.filter((call) => call.name === 'repos.scan').length, 2)
})

test('TC-004-2 边界：忙碌时第二次 fetch 不发请求', async () => {
  let releaseFetch
  const gate = new Promise((resolve) => {
    releaseFetch = resolve
  })
  const h = harness({ answers: baseAnswers({ 'repo.fetch': async () => gate }) })
  await h.controller.loadAll()
  const first = h.controller.fetchRepo()
  const second = await h.controller.fetchRepo()
  assert.deepEqual(second, { ok: false, error: '' }, '忙碌中的重复调用被拒绝')
  assert.equal(actionCalls(h, 'repo.fetch').length, 1)
  releaseFetch({ ok: true })
  await first
})

test('子仓库获取刷新后保留仓库，拉取仍然被拒绝', async () => {
  const repos = [
    { key: '', name: 'root', relPath: '', branch: 'main', head: 'h1' },
    { key: 'sub', name: 'sub', relPath: 'sub', branch: 'main', head: 'h2' }
  ]
  const h = harness({ answers: baseAnswers({
    ping: { ok: true, write: true, fetchRepository: true },
    'repos.scan': { repos, revision: 'r' }
  }) })
  await h.controller.loadAll()
  await h.controller.switchRepo('sub')
  const calls = graphCalls(h).length
  assert.deepEqual(await h.controller.fetchRepo(), { ok: true, error: '' })
  assert.deepEqual(actionCalls(h, 'repo.fetch').map(call => call.input), [{ workspaceId: 'ws-1', repoKey: 'sub' }])
  assert.equal(graphCalls(h).length, calls + 1)
  assert.equal(graphCalls(h).at(-1).input.repoKey, 'sub')
  assert.equal(h.getState().repoKey, 'sub')
  assert.equal((await h.controller.pullRepo()).ok, false)
  assert.equal(actionCalls(h, 'repo.pull').length, 0)
})

test('切换仓库后旧获取结果不能覆盖新仓库提示或重载列表', async () => {
  const { resolve, promise } = Promise.withResolvers()
  const h = harness({ answers: baseAnswers({ 'repo.fetch': () => promise }) })
  await h.controller.loadAll()
  const pending = h.controller.fetchRepo()
  assert.equal(h.getState().actionNotice.text, 'Fetching…')
  await h.controller.switchRepo('sub')
  const calls = graphCalls(h).length
  resolve({ ok: true })
  await pending
  assert.equal(h.getState().repoKey, 'sub')
  assert.equal(h.getState().actionNotice, null)
  assert.equal(h.getState().actionBusy, false)
  assert.equal(graphCalls(h).length, calls)
})

test('TC-004-2 边界：嵌套仓库不发写请求', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.switchRepo('sub')
  const outcome = await h.controller.fetchRepo()
  assert.deepEqual(outcome, { ok: false, error: '' })
  assert.equal(actionCalls(h, 'repo.fetch').length, 0)
})

test('TC-004-3 异常：worker 抛错时置 danger 提示、忙碌复位且不重载', async () => {
  const h = harness({ answers: baseAnswers({ 'repo.fetch': new Error('workspace host unavailable') }) })
  await h.controller.loadAll()
  const outcome = await h.controller.fetchRepo()
  assert.deepEqual(outcome, { ok: false, error: 'workspace host unavailable' })
  const state = h.getState()
  assert.equal(state.actionBusy, false)
  assert.deepEqual(state.actionNotice, { tone: 'danger', text: 'workspace host unavailable' })
  assert.equal(h.api.calls.filter((call) => call.name === 'repos.scan').length, 1, '失败不重新加载')
})

test('TC-005-1 正常：创建分支请求带 name 与完整 startPoint，成功后刷新并提示', async () => {
  const startPoint = 'b'.repeat(40)
  const h = harness({ answers: baseAnswers({ 'branch.create': { ok: true, branch: 'feat' } }) })
  await h.controller.loadAll()
  const outcome = await h.controller.createBranchAt('feat', startPoint)
  assert.deepEqual(outcome, { ok: true, error: '' })
  assert.deepEqual(actionCalls(h, 'branch.create').map((call) => call.input), [
    { workspaceId: 'ws-1', repoKey: '', name: 'feat', startPoint }
  ])
  assert.deepEqual(h.getState().actionNotice, { tone: 'accent', text: 'Branch feat created.' })
  assert.equal(h.api.calls.filter((call) => call.name === 'repos.scan').length, 2)
})

test('TC-005-1 正常：切换分支请求带 name，成功后刷新并提示', async () => {
  const h = harness({ answers: baseAnswers({ 'branch.switch': { ok: true, branch: 'main' } }) })
  await h.controller.loadAll()
  const outcome = await h.controller.switchBranchTo('main')
  assert.deepEqual(outcome, { ok: true, error: '' })
  assert.deepEqual(actionCalls(h, 'branch.switch').map((call) => call.input), [
    { workspaceId: 'ws-1', repoKey: '', name: 'main' }
  ])
  assert.deepEqual(h.getState().actionNotice, { tone: 'accent', text: 'Switched to main.' })
  assert.equal(h.api.calls.filter((call) => call.name === 'repos.scan').length, 2)
})

test('TC-005-2 边界：名称为空不发请求，重复提交在忙碌期被拒绝', async () => {
  let releaseCreate
  const gate = new Promise((resolve) => {
    releaseCreate = resolve
  })
  const h = harness({ answers: baseAnswers({ 'branch.create': async () => gate }) })
  await h.controller.loadAll()
  const empty = await h.controller.createBranchAt('   ', 'b'.repeat(40))
  assert.deepEqual(empty, { ok: false, error: '' })
  assert.equal(actionCalls(h, 'branch.create').length, 0, '空名称不发请求')
  const first = h.controller.createBranchAt('feat', 'b'.repeat(40))
  const second = await h.controller.createBranchAt('other', 'b'.repeat(40))
  assert.deepEqual(second, { ok: false, error: '' })
  assert.equal(actionCalls(h, 'branch.create').length, 1, '忙碌期重复提交被拒绝')
  releaseCreate({ ok: true, branch: 'feat' })
  await first
})

test('TC-005-3 异常：宿主拒绝原因进入 danger 提示并作为结果返回', async () => {
  const h = harness({ answers: baseAnswers({ 'branch.create': new Error('branch feat already exists') }) })
  await h.controller.loadAll()
  const outcome = await h.controller.createBranchAt('feat', 'b'.repeat(40))
  assert.deepEqual(outcome, { ok: false, error: 'branch feat already exists' })
  assert.deepEqual(h.getState().actionNotice, { tone: 'danger', text: 'branch feat already exists' })
  assert.equal(h.api.calls.filter((call) => call.name === 'repos.scan').length, 1, '失败不重新加载')
})

test('TC-003-1 正常：复制反馈走 actionNotice，关闭清空提示', async () => {
  const h = harness({ answers: baseAnswers() })
  h.controller.notifyCopy(true)
  assert.deepEqual(h.getState().actionNotice, { tone: 'accent', text: 'Copied' })
  h.controller.notifyCopy(false)
  assert.deepEqual(h.getState().actionNotice, { tone: 'danger', text: 'Copy failed' })
  h.controller.dismissActionNotice()
  assert.equal(h.getState().actionNotice, null)
})

// ---- DP-20261201-11 TC-015: an action settles across a same-session reload ----

test('TC-015-1 正常：动作在途时同会话刷新，动作结束仍复位忙碌并提示成功', async () => {
  let releaseFetch
  const gate = new Promise((resolve) => {
    releaseFetch = resolve
  })
  const h = harness({ answers: baseAnswers({ 'repo.fetch': async () => gate }) })
  await h.controller.loadAll()
  const action = h.controller.fetchRepo()
  assert.equal(h.getState().actionBusy, true, '前置：动作在途时忙碌')
  // A toolbar refresh re-runs the whole load while the write request is still pending.
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId, 'ws-1', '前置：刷新仍是同一工作区会话')
  releaseFetch({ ok: true })
  const outcome = await action
  assert.deepEqual(outcome, { ok: true, error: '' })
  const state = h.getState()
  assert.equal(state.actionBusy, false, '同会话刷新不得让忙碌位卡死')
  assert.deepEqual(state.actionNotice, { tone: 'accent', text: 'Fetched.' })
})

test('TC-015-2 边界：动作在途时同会话刷新，动作失败仍复位忙碌并置 danger 提示', async () => {
  let failFetch
  const gate = new Promise((resolve, reject) => {
    failFetch = reject
  })
  const h = harness({ answers: baseAnswers({ 'repo.fetch': async () => gate }) })
  await h.controller.loadAll()
  const action = h.controller.fetchRepo()
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId, 'ws-1', '前置：刷新仍是同一工作区会话')
  failFetch(new Error('network down'))
  const outcome = await action
  assert.deepEqual(outcome, { ok: false, error: 'network down' })
  const state = h.getState()
  assert.equal(state.actionBusy, false, '同会话刷新不得让忙碌位卡死')
  assert.deepEqual(state.actionNotice, { tone: 'danger', text: 'network down' })
})

test('TC-015-3 异常：动作在途时切换工作区，旧会话结果不写入新会话', async () => {
  let releaseFetch
  const gate = new Promise((resolve) => {
    releaseFetch = resolve
  })
  let context = contextOf('ws-1')
  const h = harness({ readContext: () => context, answers: baseAnswers({ 'repo.fetch': async () => gate }) })
  await h.controller.loadAll()
  const action = h.controller.fetchRepo()
  assert.equal(h.getState().actionBusy, true, '前置：动作在途时忙碌')
  // A real focus switch ends the session: its reset already cleared the busy slot and the result line.
  context = contextOf('ws-2')
  h.controller.onWorkspaceChanged({ context })
  await flush()
  assert.equal(h.getState().workspaceId, 'ws-2', '前置：已切到新工作区会话')
  releaseFetch({ ok: true })
  const outcome = await action
  assert.deepEqual(outcome, { ok: true, error: '' }, '旧会话的动作按成功收尾但不写新会话')
  const state = h.getState()
  assert.equal(state.actionBusy, false, '切换后忙碌位保持清空')
  assert.equal(state.actionNotice, null, '旧会话的结果提示不得出现在新会话')
})

// ---- DP-20261208-01 (REQ-002..005 / REQ-010..012): WIP file staging actions ----

/** One-file wip.status answer (the file-stage tests share it). */
function wipWithFile(overrides = {}) {
  return {
    files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false, conflicted: false }],
    summary: { add: 0, mod: 1, del: 0 },
    ...overrides
  }
}

test('TC-010-1 正常：stagePaths 成功 → 一次 files.stage 请求、只重读 wip.status、不发 graph.load、选中保持 WIP', async () => {
  let staged = false
  const h = harness({
    answers: baseAnswers({
      'wip.status': () =>
        staged
          ? {
              files: [{ path: 'a.txt', staged: 'M', unstaged: null, untracked: false, conflicted: false }],
              summary: { add: 0, mod: 1, del: 0 }
            }
          : wipWithFile(),
      'files.stage': () => {
        staged = true
        return { ok: true }
      }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP', '前置：WIP 行默认选中')
  const graphsBefore = graphCalls(h).length
  const wipReadsBefore = actionCalls(h, 'wip.status').length
  const outcome = await h.controller.stagePaths(['a.txt'])
  assert.deepEqual(outcome, { ok: true, error: '' })
  assert.deepEqual(actionCalls(h, 'files.stage').map((call) => call.input), [
    { workspaceId: 'ws-1', repoKey: '', paths: ['a.txt'] }
  ])
  assert.equal(actionCalls(h, 'wip.status').length, wipReadsBefore + 1, '动作后只重读一次 wip.status')
  assert.equal(graphCalls(h).length, graphsBefore, '动作后不发 graph.load')
  const state = h.getState()
  assert.equal(state.selectedSha, 'WIP')
  assert.equal(state.actionBusy, false)
  assert.equal(state.actionNotice, null, '成功不写结果提示')
  assert.deepEqual(
    state.files.files.map((row) => [row.path, row.area, row.staged]),
    [['a.txt', 'staged', true]],
    '列表按新状态重建'
  )
})

test('TC-010-1 正常：discardFile 走 files.discard 并重建列表', async () => {
  let discarded = false
  const h = harness({
    answers: baseAnswers({
      'wip.status': () => (discarded ? { files: [], summary: { add: 0, mod: 0, del: 0 } } : wipWithFile()),
      'files.discard': () => {
        discarded = true
        return { ok: true }
      }
    })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.discardFile('a.txt')
  assert.deepEqual(outcome, { ok: true, error: '' })
  assert.deepEqual(actionCalls(h, 'files.discard').map((call) => call.input), [
    { workspaceId: 'ws-1', repoKey: '', paths: ['a.txt'] }
  ])
  assert.deepEqual(h.getState().files.files, [])
})

test('TC-010-2 边界：动作成功后自身 gitChanged 被抑制，窗口外的同类事件照常整页重载', async () => {
  const answers = baseAnswers({ 'wip.status': wipWithFile(), 'files.stage': { ok: true } })
  const h = harness({ answers })
  await h.controller.loadAll()
  await h.controller.stagePaths(['a.txt'])
  h.controller.onGitChanged({ workspaceId: 'ws-1' })
  assert.equal(h.timers.pendingCount(), 0, '1.5s 抑制窗内的自身事件被忽略')

  const outside = harness({ answers, gitChangedSuppressMs: 0 })
  await outside.controller.loadAll()
  await outside.controller.stagePaths(['a.txt'])
  const before = graphCalls(outside).length
  outside.controller.onGitChanged({ workspaceId: 'ws-1' })
  assert.equal(outside.timers.pendingCount(), 1, '窗口外事件进入去抖')
  outside.timers.flush()
  await flush()
  assert.equal(graphCalls(outside).length, before + 1, '窗口外事件整页重载')
})

test('TC-010-3 异常：宿主拒绝 → danger 提示、列表保持原样、不重读 wip', async () => {
  const h = harness({
    answers: baseAnswers({ 'wip.status': wipWithFile(), 'files.stage': new Error('index.lock exists') })
  })
  await h.controller.loadAll()
  const before = h.getState().files.files
  const wipReads = actionCalls(h, 'wip.status').length
  const outcome = await h.controller.stagePaths(['a.txt'])
  assert.deepEqual(outcome, { ok: false, error: 'index.lock exists' })
  assert.deepEqual(h.getState().actionNotice, { tone: 'danger', text: 'index.lock exists' })
  assert.equal(h.getState().files.files, before, '失败时列表保持原样')
  assert.equal(actionCalls(h, 'wip.status').length, wipReads, '失败不重读')
  assert.equal(h.getState().actionBusy, false)
})

test('TC-010-3 边界：动作在途时第二次文件动作被单飞栅拒绝', async () => {
  let releaseStage
  const gate = new Promise((resolve) => {
    releaseStage = resolve
  })
  const h = harness({ answers: baseAnswers({ 'wip.status': wipWithFile(), 'files.stage': async () => gate }) })
  await h.controller.loadAll()
  const first = h.controller.stagePaths(['a.txt'])
  const second = await h.controller.stagePaths(['b.txt'])
  assert.deepEqual(second, { ok: false, error: '' })
  assert.equal(actionCalls(h, 'files.stage').length, 1, '忙碌期重复动作被拒绝')
  releaseStage({ ok: true })
  await first
})

test('TC-011-1/2 正常/边界：WIP 行按 area 携带 staged 标记，同文件两侧各自打开对应差异', async () => {
  const h = harness({
    answers: baseAnswers({
      'wip.status': {
        files: [
          { path: 'both.txt', staged: 'M', unstaged: 'M', untracked: false, conflicted: false },
          { path: 'new.txt', staged: null, unstaged: null, untracked: true, conflicted: false }
        ],
        summary: { add: 1, mod: 1, del: 0 }
      }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP')
  const rows = h.getState().files.files
  const stagedRow = rows.find((row) => row.path === 'both.txt' && row.area === 'staged')
  const unstagedRow = rows.find((row) => row.path === 'both.txt' && row.area === 'unstaged')
  const untrackedRow = rows.find((row) => row.path === 'new.txt')
  assert.equal(stagedRow.staged, true)
  assert.equal(unstagedRow.staged, false)
  assert.equal(untrackedRow.staged, false)
  assert.equal(untrackedRow.area, 'untracked')
  // The App passes the row's staged flag (area-derived) through to the host request.
  await h.controller.openFileDiff('WIP', 'both.txt', stagedRow.staged, stagedRow.area)
  // The pressed side keys the row highlight: the same path in the other group stays unselected.
  assert.equal(h.getState().selectedFile, 'staged:both.txt')
  assert.deepEqual(actionCalls(h, 'file.openDiff').at(-1).input, {
    workspaceId: 'ws-1',
    repoKey: '',
    sha: 'WIP',
    path: 'both.txt',
    staged: true
  })
  await h.controller.openFileDiff('WIP', 'both.txt', unstagedRow.staged, unstagedRow.area)
  assert.equal(actionCalls(h, 'file.openDiff').at(-1).input.staged, false)
  assert.equal(h.getState().selectedFile, 'unstaged:both.txt')
  await h.controller.openFileDiff('WIP', 'new.txt', untrackedRow.staged)
  assert.equal(actionCalls(h, 'file.openDiff').at(-1).input.staged, false)
})

test('TC-010-4 边界：刷新后 WIP 仍选中时，变更列表用新状态重建', async () => {
  // One file gains a staged side between two loads: the selection stays, the list must not.
  let wipAnswer = {
    files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false, conflicted: false }],
    summary: { add: 0, mod: 1, del: 0 }
  }
  const h = harness({ answers: baseAnswers({ 'wip.status': () => wipAnswer }) })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP')
  assert.deepEqual(h.getState().files.files.map((row) => row.area), ['unstaged'])

  wipAnswer = {
    files: [{ path: 'a.txt', staged: 'M', unstaged: 'M', untracked: false, conflicted: false }],
    summary: { add: 0, mod: 1, del: 0 }
  }
  await h.controller.loadAll()

  assert.equal(h.getState().selectedSha, 'WIP', '刷新后仍选中工作区变更行')
  assert.deepEqual(
    h.getState().files.files.map((row) => row.area),
    ['staged', 'unstaged'],
    '刷新后的列表反映新的两侧状态，而不是沿用旧行'
  )
})

test('TC-011-3 异常：非 WIP 选中行不携带 staged 语义（staged:false）', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'h1')
  await h.controller.openFileDiff('h1', 'a.txt', false)
  const call = actionCalls(h, 'file.openDiff').at(-1)
  assert.equal(call.input.staged, false)
})

test('TC-012-2 边界（控制器）：stageSupported 由 ping.stage 驱动，缺省为 false', async () => {
  const on = harness({ answers: baseAnswers({ ping: { ok: true, write: true, stage: true } }) })
  await on.controller.loadAll()
  assert.equal(on.getState().stageSupported, true)
  assert.equal(on.getState().writeSupported, true)
  const off = harness({ answers: baseAnswers({ ping: { ok: true, write: true } }) })
  await off.controller.loadAll()
  assert.equal(off.getState().stageSupported, false, '老宿主无 git.stage → 动作隐藏')
  assert.equal(off.getState().writeSupported, true, '写能力与暂存能力分开探测')
})

test('TC-013-1 正常：changes 组头批量暂存一次请求包含组内全部路径', async () => {
  const h = harness({
    answers: baseAnswers({
      'wip.status': {
        files: [
          { path: 'a.txt', staged: null, unstaged: 'M', untracked: false, conflicted: false },
          { path: 'b.txt', staged: null, unstaged: null, untracked: true, conflicted: false },
          { path: 'c.txt', staged: 'M', unstaged: null, untracked: false, conflicted: false }
        ],
        summary: { add: 1, mod: 2, del: 0 }
      },
      'files.stage': { ok: true }
    })
  })
  await h.controller.loadAll()
  const changes = h
    .getState()
    .files.files.filter((row) => row.area !== 'staged')
    .map((row) => row.path)
  assert.deepEqual(changes, ['a.txt', 'b.txt'])
  await h.controller.stagePaths(changes)
  assert.deepEqual(actionCalls(h, 'files.stage').at(-1).input.paths, ['a.txt', 'b.txt'], '一次请求包含整组路径')
})

test('TC-013-2 边界：空组路径不发请求', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const outcome = await h.controller.stagePaths([])
  assert.deepEqual(outcome, { ok: false, error: '' })
  assert.equal(actionCalls(h, 'files.stage').length, 0)
})

test('TC-013-3 异常：超过 2000 条路径直接拒绝并提示，不发请求', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const outcome = await h.controller.stagePaths(Array.from({ length: 2001 }, (_, i) => `f${i}.txt`))
  assert.equal(outcome.ok, false)
  assert.equal(actionCalls(h, 'files.stage').length, 0, '超限不发请求')
  assert.equal(h.getState().actionNotice.tone, 'danger')
  assert.match(h.getState().actionNotice.text, /2000/)
})

// ---- DP-20261208-02 (REQ-016 / REQ-017 / REQ-020): the commit box controller flows ----

/** One-file wip.status answer with the file on the staged side (commit-flow tests share it). */
function wipStagedFile() {
  return {
    files: [{ path: 'a.txt', staged: 'M', unstaged: null, untracked: false, conflicted: false }],
    summary: { add: 0, mod: 1, del: 0 }
  }
}

test('TC-017-1 正常：暂存非空 → 仅发一次 commit.create（信息 trim 后转发）', async () => {
  const h = harness({
    answers: baseAnswers({ 'wip.status': wipStagedFile(), 'commit.create': { ok: true, sha: 'h2' } })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP', '前置：WIP 行默认选中')
  const outcome = await h.controller.commitStaged('  feat: msg  ')
  assert.equal(outcome.ok, true)
  assert.equal(actionCalls(h, 'files.stage').length, 0, '已有暂存行时不重复暂存')
  assert.deepEqual(actionCalls(h, 'commit.create').map((call) => call.input), [
    { workspaceId: 'ws-1', repoKey: '', message: 'feat: msg' }
  ])
  assert.equal(h.getState().actionBusy, false)
})

test('TC-017-2 边界：暂存为空、更改非空 → 先 files.stage(全部更改) 再 commit.create', async () => {
  const h = harness({
    answers: baseAnswers({
      'wip.status': {
        files: [
          { path: 'a.txt', staged: null, unstaged: 'M', untracked: false, conflicted: false },
          { path: 'b.txt', staged: null, unstaged: null, untracked: true, conflicted: false }
        ],
        summary: { add: 1, mod: 1, del: 0 }
      },
      'files.stage': { ok: true },
      'commit.create': { ok: true, sha: 'h2' }
    })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.commitStaged('feat: all')
  assert.equal(outcome.ok, true)
  assert.deepEqual(actionCalls(h, 'files.stage').map((call) => call.input), [
    { workspaceId: 'ws-1', repoKey: '', paths: ['a.txt', 'b.txt'] }
  ])
  const names = h.api.calls.map((call) => call.name)
  assert.ok(names.indexOf('files.stage') < names.indexOf('commit.create'), '先暂存全部更改再提交')
})

test('TC-017-2 边界：提交在途时第二次提交被写栅拒绝', async () => {
  let releaseCommit
  const gate = new Promise((resolve) => {
    releaseCommit = resolve
  })
  const h = harness({
    answers: baseAnswers({ 'wip.status': wipStagedFile(), 'commit.create': async () => gate })
  })
  await h.controller.loadAll()
  const first = h.controller.commitStaged('feat: one')
  const second = await h.controller.commitStaged('feat: two')
  assert.deepEqual(second, { ok: false, sha: null, error: '' })
  assert.equal(actionCalls(h, 'commit.create').length, 1, '忙碌期重复提交被拒绝')
  releaseCommit({ ok: true, sha: 'h1' })
  await first
})

test('TC-017-2 边界：已有暂存行时更改超限也不阻止直接提交（不发暂存）', async () => {
  const files = [
    { path: 'staged.txt', staged: 'M', unstaged: null, untracked: false, conflicted: false },
    ...Array.from({ length: 2001 }, (_, i) => ({ path: `f${i}.txt`, staged: null, unstaged: 'M', untracked: false, conflicted: false }))
  ]
  const h = harness({
    answers: baseAnswers({
      'wip.status': { files, summary: { add: 0, mod: files.length, del: 0 } },
      'commit.create': { ok: true, sha: 'h2' }
    })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.commitStaged('feat: staged only')
  assert.equal(outcome.ok, true, '有暂存行时直接提交，不受更改组路径上限影响')
  assert.equal(actionCalls(h, 'files.stage').length, 0)
  assert.equal(actionCalls(h, 'commit.create').length, 1)
})

test('TC-017-3 异常：空白信息不发请求（连暂存都不发）', async () => {
  const h = harness({
    answers: baseAnswers({ 'wip.status': wipWithFile(), 'files.stage': { ok: true }, 'commit.create': { ok: true, sha: 'h2' } })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.commitStaged('   ')
  assert.deepEqual(outcome, { ok: false, sha: null, error: '' })
  assert.equal(actionCalls(h, 'files.stage').length, 0)
  assert.equal(actionCalls(h, 'commit.create').length, 0)
})

test('TC-017-3 异常：宿主拒绝 → danger 提示并返回原因', async () => {
  const h = harness({
    answers: baseAnswers({ 'wip.status': wipStagedFile(), 'commit.create': new Error('nothing to commit') })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.commitStaged('feat: x')
  assert.deepEqual(outcome, { ok: false, sha: null, error: 'nothing to commit' })
  assert.deepEqual(h.getState().actionNotice, { tone: 'danger', text: 'nothing to commit' })
  assert.equal(h.getState().actionBusy, false)
})

test('TC-018-1 正常：生成成功返回 message 并转发仓库键，不占写栅', async () => {
  const h = harness({
    answers: baseAnswers({ 'commit.generateMessage': { success: true, message: 'feat: generated' } })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.generateCommitMessage()
  assert.deepEqual(outcome, { ok: true, message: 'feat: generated', error: '' })
  assert.deepEqual(actionCalls(h, 'commit.generateMessage').map((call) => call.input), [
    { workspaceId: 'ws-1', repoKey: '' }
  ])
  assert.equal(h.getState().actionBusy, false, '生成不占写栅')
})

test('TC-018-2 边界：生成中重复调用只发一次请求', async () => {
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const h = harness({ answers: baseAnswers({ 'commit.generateMessage': async () => gate }) })
  await h.controller.loadAll()
  const first = h.controller.generateCommitMessage()
  const second = await h.controller.generateCommitMessage()
  assert.deepEqual(second, { ok: false, message: '', error: '' })
  assert.equal(actionCalls(h, 'commit.generateMessage').length, 1, '生成在途时不再发请求')
  release({ success: true, message: 'from host' })
  assert.deepEqual(await first, { ok: true, message: 'from host', error: '' })
})

test('TC-018-3 异常：生成失败返回 error，不写全局提示、不占写栅', async () => {
  const h = harness({
    answers: baseAnswers({ 'commit.generateMessage': { success: false, error: 'no account' } })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.generateCommitMessage()
  assert.deepEqual(outcome, { ok: false, message: '', error: 'no account' })
  assert.equal(h.getState().actionNotice, null)
  assert.equal(h.getState().actionBusy, false)
})

test('TC-022-1 正常：提交成功后整页重载并选中新 HEAD', async () => {
  let head = 'h1'
  let wip = wipWithFile()
  const h = harness({
    answers: baseAnswers({
      'repos.scan': () => ({
        repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head, isSubmodule: false }],
        revision: 'r'
      }),
      graphContext: () => ({ branches: [{ name: 'main', sha: head, isHead: true }], tags: [] }),
      'graph.load': () => ({ commits: [row(head)], nextCursor: null, revision: 'r' }),
      'wip.status': () => wip,
      'files.stage': { ok: true },
      'commit.create': () => {
        head = 'h2'
        wip = { files: [], summary: { add: 0, mod: 0, del: 0 } }
        return { ok: true, sha: 'h2' }
      }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP', '前置：WIP 行默认选中')
  const outcome = await h.controller.commitStaged('feat: msg')
  assert.deepEqual(outcome, { ok: true, sha: 'h2', error: '' })
  const state = h.getState()
  assert.equal(state.selectedSha, 'h2', '选中提交后的新 HEAD')
  assert.equal(state.actionNotice, null, '成功不写全局提示')
  assert.equal(state.actionBusy, false)
  assert.equal(graphCalls(h).length, 2, '提交成功后整页重载一次')
})

test('TC-022-2 边界：宿主 HEAD 未变 → 保持 WIP，不强制选行', async () => {
  const h = harness({
    answers: baseAnswers({
      'wip.status': wipWithFile(),
      'files.stage': { ok: true },
      'commit.create': { ok: true, sha: 'h1' }
    })
  })
  await h.controller.loadAll()
  const outcome = await h.controller.commitStaged('feat: msg')
  assert.equal(outcome.ok, true)
  assert.equal(h.getState().selectedSha, 'WIP', 'HEAD 未变时保持工作区变更行')
})

test('TC-022-3 异常：失败保留选中与列表，只写结果提示', async () => {
  const h = harness({
    answers: baseAnswers({ 'wip.status': wipStagedFile(), 'commit.create': new Error('index.lock exists') })
  })
  await h.controller.loadAll()
  const filesBefore = h.getState().files.files
  const graphs = graphCalls(h).length
  const outcome = await h.controller.commitStaged('feat: x')
  assert.deepEqual(outcome, { ok: false, sha: null, error: 'index.lock exists' })
  assert.equal(h.getState().selectedSha, 'WIP')
  assert.equal(h.getState().files.files, filesBefore, '失败不重建列表')
  assert.equal(graphCalls(h).length, graphs, '失败不整页重载')
})

test('TC-023 边界（控制器）：commitSupported 由 ping.commit 驱动，缺省为 false', async () => {
  const on = harness({ answers: baseAnswers({ ping: { ok: true, write: true, stage: true, commit: true } }) })
  await on.controller.loadAll()
  assert.equal(on.getState().commitSupported, true)
  const off = harness({ answers: baseAnswers({ ping: { ok: true, write: true, stage: true } }) })
  await off.controller.loadAll()
  assert.equal(off.getState().commitSupported, false, '老宿主无 git.commit → 提交框不渲染')
})

// ---- DP-20261209-02 (REQ-002/REQ-003): region splitter persistence ----

test('TC-003-1 正常：setRegionSplit 落地状态并持久化 layout.regionSplit', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.setRegionSplit(0.4)
  assert.equal(h.getState().regionShare, 0.4)
  const write = (h.api.storageWrites ?? []).at(-1)
  assert.equal(write.key, 'layout.regionSplit')
  assert.equal(write.value, 0.4)
})

test('TC-003-2 边界：连续两次拖动只保留最后一次比例', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.setRegionSplit(0.35)
  await h.controller.setRegionSplit(0.55)
  assert.equal(h.getState().regionShare, 0.55)
  const writes = (h.api.storageWrites ?? []).filter((write) => write.key === 'layout.regionSplit')
  assert.deepEqual(writes.map((write) => write.value), [0.35, 0.55], '每枚松手写一次，最后写入值即当前值')
})

test('TC-003-3 异常：storage 写失败保留内存比例并给出偏好提示', async () => {
  const h = harness({ answers: baseAnswers() })
  h.api.storageSet = async () => {
    throw new Error('storage down')
  }
  await h.controller.setRegionSplit(0.6)
  assert.equal(h.getState().regionShare, 0.6, '内存值仍生效')
  assert.equal(h.getState().prefWarning, 'storage down')
})

test('TC-010 loaded upstream flows into clipped window layout seeds', async () => {
  const h = harness({
    answers: baseAnswers({
      graphContext: { branches: [], tags: [], upstreamSha: 'tracked' },
      'graph.load': ({ cursor }) => ({
        commits: cursor === 0 ? [row('h1', 'first', 'tracked')] : [row('c' + cursor)],
        nextCursor: cursor < 1000 ? cursor + 200 : null,
        revision: 'r'
      })
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().upstreamSha, 'tracked')
  for (let i = 0; i < 5; i++) await h.controller.loadOlderBlock()
  assert.equal(h.getState().windowSeed.active[1].colorIndex, -2)
})

test('TC-009 搜索先于主线定位返回时，旧定位结果不再覆盖搜索窗口', async () => {
  let finish
  const h = harness({ answers: baseAnswers({
    graphContext: { branches: [{ name: 'b', sha: 'tip' }] },
    'graph.load': ({ cursor, search }) => {
      if (search) return { commits: [row('found')], nextCursor: null }
      if (!cursor) return { commits: [row('h1')], nextCursor: 200 }
      return new Promise(resolve => { finish = resolve })
    }
  }) })
  await h.controller.loadAll()
  const pending = h.controller.switchBranch('b')
  await flush()
  assert.equal(typeof finish, 'function')
  h.controller.searchInput('query')
  h.timers.flush()
  await flush()
  finish({ commits: [row('tip')], nextCursor: null })
  await pending
  assert.deepEqual(h.getState().commits.map(commit => commit.sha), ['found'])
  assert.equal(h.getState().selectedSha, null)
  assert.equal(h.getState().mainlineReveal, null)
  assert.equal(h.getState().loading, false)
})

test('TC-009 刷新发现主线删除时不沿用旧提交详情', async () => {
  const answers = baseAnswers()
  const h = harness({ answers })
  await h.controller.loadAll()
  await h.controller.switchBranch('main')
  assert.equal(h.getState().selectedSha, 'h1')
  answers.graphContext = { branches: [] }
  await h.controller.loadAll()
  assert.equal(h.getState().error?.kind, 'readFailed')
  assert.equal(h.getState().selectedSha, null)
  assert.equal(h.getState().files.status, 'idle')
  assert.equal(h.getState().mainlineReveal, null)
})

test('TC-007 首次打开无 WIP 的仓库时，跨页定位非首页 HEAD', async () => {
  const first = Array.from({ length: 200 }, (_, n) => row('topic-' + n))
  const h = harness({ answers: baseAnswers({
    'graph.load': ({ cursor }) => cursor === 0
      ? { commits: first, nextCursor: 200 }
      : { commits: [row('h1')], nextCursor: null }
  }) })
  await h.controller.loadAll()
  assert.deepEqual(graphCalls(h).map(call => call.input.cursor), [0, 200])
  assert.equal(h.getState().selectedSha, 'h1')
  assert.equal(h.getState().commits[200].sha, 'h1')
  assert.deepEqual(h.getState().mainlineReveal, { sha: 'h1' })
  assert.equal(actionCalls(h, 'commit.files').at(-1).input.sha, 'h1')
})

// ---- DP-20261221-03 (REQ-003): read-only precheck before switching branches ----

test('TC-003-1 正常：工作区有变更时 checkBranchSwitch 返回不干净原因且不发 branch.switch 不写状态', async () => {
  const h = harness({
    answers: baseAnswers({
      'wip.status': {
        files: [{ path: 'a.txt', area: 'unstaged' }],
        summary: { add: 0, mod: 1, del: 0 }
      }
    })
  })
  await h.controller.loadAll()
  const dispatchedBefore = h.dispatches.length
  const outcome = await h.controller.checkBranchSwitch('feature')
  assert.equal(outcome.ok, false)
  assert.match(outcome.reason, /1/)
  assert.match(outcome.reason, /uncommitted/)
  assert.equal(actionCalls(h, 'branch.switch').length, 0, '预检不调用宿主切换')
  assert.equal(h.getState().actionBusy, false, '预检不占用写槽')
  assert.equal(h.getState().actionNotice, null, '预检不写顶部提示')
  assert.equal(h.dispatches.length, dispatchedBefore, '预检是纯读取，不派发状态动作')
})

test('TC-003-2 边界：未跟踪文件同样判脏；干净返回 ok；非根仓库/忙态返回空原因', async () => {
  const untracked = harness({
    answers: baseAnswers({
      'wip.status': {
        files: [{ path: 'new.txt', area: 'untracked' }],
        summary: { add: 1, mod: 0, del: 0 }
      }
    })
  })
  await untracked.controller.loadAll()
  const dirtyOutcome = await untracked.controller.checkBranchSwitch('feature')
  assert.equal(dirtyOutcome.ok, false)
  assert.match(dirtyOutcome.reason, /1/)

  const clean = harness({ answers: baseAnswers() })
  await clean.controller.loadAll()
  assert.deepEqual(await clean.controller.checkBranchSwitch('feature'), { ok: true, reason: '' })

  await clean.controller.switchRepo('sub')
  assert.deepEqual(await clean.controller.checkBranchSwitch('feature'), { ok: false, reason: '' }, '嵌套仓库不预检')

  let releaseFetch
  const gate = new Promise((resolve) => {
    releaseFetch = resolve
  })
  const busy = harness({ answers: baseAnswers({ 'repo.fetch': async () => gate }) })
  await busy.controller.loadAll()
  const action = busy.controller.fetchRepo()
  assert.equal(busy.getState().actionBusy, true, '前置：写动作在途')
  const wipCallsBefore = actionCalls(busy, 'wip.status').length
  assert.deepEqual(await busy.controller.checkBranchSwitch('feature'), { ok: false, reason: '' }, '忙碌态不预检')
  assert.equal(actionCalls(busy, 'wip.status').length, wipCallsBefore, '忙碌态不发 wip.status')
  releaseFetch({ ok: true })
  await action
})

test('TC-003-3 异常：wip.status 抛错返回失败文本；会话切换后丢弃预检结果', async () => {
  const answers = baseAnswers()
  const h = harness({ answers })
  await h.controller.loadAll()
  answers['wip.status'] = new Error('status read failed')
  assert.deepEqual(await h.controller.checkBranchSwitch('feature'), { ok: false, reason: 'status read failed' })
  assert.equal(actionCalls(h, 'branch.switch').length, 0)

  let releaseStatus
  const gate = new Promise((resolve) => {
    releaseStatus = resolve
  })
  const switched = harness({ answers: baseAnswers() })
  await switched.controller.loadAll()
  switched.api.calls.length = 0
  const statusAnswers = switched.api
  // Route the precheck's wip.status to a gate so the workspace switch can overtake it.
  const originalRequest = statusAnswers.request.bind(statusAnswers)
  statusAnswers.request = async (name, input) => {
    if (name === 'wip.status') {
      statusAnswers.calls.push({ name, input })
      return gate
    }
    return originalRequest(name, input)
  }
  const pending = switched.controller.checkBranchSwitch('feature')
  await flush()
  switched.controller.onWorkspaceChanged({ context: contextOf('ws-2') })
  await flush()
  releaseStatus({ files: [], summary: { add: 0, mod: 0, del: 0 } })
  assert.deepEqual(await pending, { ok: false, reason: '' }, '会话切换后预检结果作废')
})

test('首次只取定位仓库，未展开选择器不加载分支列表', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  assert.equal(h.api.calls.find(call => call.name === 'repos.scan').input.limit, 1)
  assert.equal(h.api.calls.some(call => call.name === 'branches.list'), false)
  await h.controller.loadBranchPage({ offset: 200, limit: 10, query: 'feat' })
  assert.deepEqual(h.api.calls.at(-1).input, { workspaceId: 'ws-1', repoKey: '', offset: 200, limit: 10, query: 'feat' })
})

test('提交信息加宽、排序和显隐均独立持久化，重开后恢复且不请求额外统计', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  const loads = () => h.api.calls.filter((call) => call.name === 'graph.load').length
  const before = loads()
  await h.controller.setColWidth('message', 640)
  await h.controller.setColWidth('author', 151)
  await h.controller.moveColumn('datetime', 'message')
  for (const id of ['author', 'datetime', 'sha']) await h.controller.toggleColumn(id)
  assert.equal(loads(), before)
  const writes = h.api.storageWrites
  const storage = Object.fromEntries(writes.map(({ key, value }) => [key, value]))
  const restored = harness({ answers: baseAnswers(), storage })
  await restored.controller.loadAll()
  const order = ['datetime', 'message', 'author', 'sha', 'changes']
  assert.deepEqual(restored.getState().columnOrder, order)
  assert.deepEqual(restored.getState().visibleColumns, { author: false, datetime: false, sha: false, changes: false })
  await restored.controller.toggleColumn('author')
  assert.deepEqual(restored.getState().visibleColumns, { author: true, datetime: false, sha: false, changes: false })
  assert.deepEqual(restored.getState().colWidths, { message: 640, author: 151 })
  assert.deepEqual(restored.getState().columnOrder, order)
  const count = writes.length
  await h.controller.moveColumn('graph', 'author')
  await h.controller.moveColumn('author', 'author')
  assert.equal(writes.length, count)
})

test('Bot 目标按主树初始化，重新进入仍定位主树，删除与解绑清空，重绑重新选择', async () => {
  const focus = contextOf('folder:home')
  const targets = [{workspaceId:'linked',repoKey:'r',repoName:'r'}, {workspaceId:'root',repoKey:'r',repoName:'r',isMainWorktree:true,branch:'trunk'}]
  let directory = {botId:'bot',projectId:'p',targets:targets.map(t=>({...t,projectId:'p'}))}
  const options = {readContext:focus, answers:baseAnswers({...workspaceAnswers(),'workspace.targets':()=>directory})}
  const h = harness(options)
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId,'root')
  await h.controller.selectTarget('linked')
  assert.equal(h.getState().commits[0].sha,'commit-linked')
  assert.equal(focus.workspaceId,'folder:home')
  const storage = {'git.target.bot':{projectId:'p',worktrees:[['p','linked']]}}
  const restored = harness({...options,storage})
  await restored.controller.loadAll()
  assert.equal(restored.getState().workspaceId,'root')
  await restored.controller.selectTarget('linked')
  directory = {...directory,botId:'other'}
  const other = harness({...options,storage})
  await other.controller.loadAll()
  assert.equal(other.getState().workspaceId,'root')
  directory = {...directory,botId:'bot',targets:directory.targets.slice(1)}
  restored.controller.onWorkspaceChanged({context:focus})
  await flush()
  assert.equal(restored.getState().workspaceId,null)
  assert.deepEqual(restored.getState().commits,[])
  directory = {...directory,projectId:'new',targets:directory.targets.map(t=>({...t,projectId:'new'}))}
  restored.controller.onWorkspaceChanged({context:focus})
  await flush()
  assert.equal(restored.getState().workspaceId,'root')
  directory = {...directory,projectId:null,targets:[]}
  restored.controller.onWorkspaceChanged({context:focus})
  await flush()
  assert.equal(restored.getState().repoKey,null)
})

test('首个仓库无主树时禁止自动改投后续仓库', async () => {
  const h = harness({readContext:contextOf('folder:home'),answers:baseAnswers({...workspaceAnswers(),
    'workspace.targets':()=>({botId:'b',projectId:'p',targets:[{projectId:'p',workspaceId:'a',repoKey:'a',repoName:'a'},{projectId:'p',workspaceId:'b',repoKey:'b',repoName:'b',isMainWorktree:true}]})})})
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId,null)
  assert.equal(h.api.calls.some(c=>c.name==='repos.scan'),false)
})

test('Bot 同名跨仓分页切树，迟到的图不得覆盖新目标', async () => {
  let release
  const answers = workspaceAnswers()
  const h = harness({
    readContext: contextOf('folder:bot'),
    answers: baseAnswers({
      ...answers,
      'workspace.targets': ({ offset }) => ({
        botId: 'b', projectId: 'p', nextOffset: offset === 0 ? 1 : null,
        targets: [{ projectId:'p', workspaceId: offset ? 'other' : 'main', repoKey: String(offset), repoName: 'same', isMainWorktree: true }]
      }),
      'workspace.location': ({workspaceId}) => ({path:'/' + workspaceId}),
      'graph.load': input => input.workspaceId === 'other'
        ? new Promise(resolve => { release = () => resolve(answers['graph.load'](input)) })
        : answers['graph.load'](input)
    })
  })
  await h.controller.loadAll()
  const pending = h.controller.selectTarget('other')
  await flush()
  await h.controller.selectTarget('main')
  release()
  await pending
  assert.equal(h.getState().workspacePath, '/main')
  assert.equal(h.getState().selectedSha, 'commit-main')
  assert.equal(h.getState().files.files[0].path, 'main.txt')
})

test('AC-005 Bot 切树清空差异，忽略迟到结果，同文件最后一次请求生效', async () => {
  let release
  const answers = baseAnswers({
    ...workspaceAnswers(),
    'workspace.targets': () => ({botId:'b',projectId:'p',targets:['main','other'].map(workspaceId =>
      ({projectId:'p',workspaceId,repoKey:workspaceId,repoName:workspaceId,isMainWorktree:true}))}),
    'workspace.location': ({workspaceId}) => ({path:'/'+workspaceId}),
    'file.openDiff': () => new Promise(resolve => { release = resolve })
  })
  const h = harness({readContext: contextOf('folder:bot'), answers})
  await h.controller.loadAll()
  const open = () => h.controller.openFileDiff('commit-main','main.txt',false)
  const pending = open()
  answers['file.openDiff'] = {kind:'binary'}
  await open()
  release({kind:'text',patch:'+old'})
  await pending
  assert.deepEqual(h.getState().preview, {path:'main.txt',kind:'binary'})
  h.controller.closePreview()
  assert.equal(h.getState().preview,null)
  answers['file.openDiff'] = {kind:'text',patch:'+new'}
  await open()
  assert.equal(h.getState().preview.patch,'+new')
  answers['file.openDiff'] = () => new Promise(resolve => { release = resolve })
  const late = open()
  await h.controller.selectTarget('other')
  release({kind:'binary'})
  await late
  assert.equal(h.getState().preview,null)
})

test('AC-005 Bot 仅混合文件未暂存侧请求索引基准，失败清空旧预览', async () => {
  const answers = baseAnswers({
    'workspace.targets': () => ({ botId: 'b', projectId: 'p', targets: [
      { projectId:'p', workspaceId: 'bot-git:scope', repoKey: 'root', repoName: 'root', isMainWorktree: true }
    ] }),
    'wip.status': {
      files: [{ path: 'both', staged: 'M', unstaged: 'M', untracked: false, conflicted: false }],
      summary: { add: 0, mod: 1, del: 0 }
    },
    'file.openDiff': { kind: 'text', patch: '+new' }
  })
  const h = harness({ readContext: contextOf('folder:bot'), answers })
  await h.controller.loadAll()
  await h.controller.openFileDiff('WIP', 'both', false, 'unstaged')
  assert.equal(actionCalls(h, 'file.openDiff').at(-1).input.hasStaged, true)
  assert.equal(h.getState().preview.patch, '+new')
  answers['file.openDiff'] = new Error('unbound')
  await h.controller.openFileDiff('WIP', 'both', true, 'staged')
  assert.equal(actionCalls(h, 'file.openDiff').at(-1).input.hasStaged, undefined)
  assert.equal(h.getState().preview, null)
  assert.equal(h.getState().openError, 'unbound')
})

function projectFixture(boundWorkspaceId = null, projectId = 'B', locale = 'en') {
  const targets = ['a','dev','b'].map(workspaceId => ({
    workspaceId, projectId: workspaceId === 'b' ? 'B' : 'A', projectName: workspaceId === 'b' ? '乙' : '甲',
    repoName: 'demo', repoKey: 'r', displayName: workspaceId, branch: 'main', isMainWorktree: workspaceId !== 'dev'
  }))
  const storage = {}
  const h = harness({locale,storage,readContext:contextOf('folder:home'), answers:baseAnswers({
    ...workspaceAnswers(),
    'workspace.targets': () => ({botId:'bot',projectId,boundWorkspaceId,targets: boundWorkspaceId ? targets.filter(t => t.workspaceId === boundWorkspaceId) : targets}),
    'repos.scan': ({workspaceId,selected,query,limit,offset}) => {
      const all = ['', 'nested'].map(key => ({key,relPath:key,name:key || workspaceId,head:'commit-'+workspaceId,branch:'main'}))
        .filter(r => r.name.includes(query))
      const start = selected != null ? Math.max(0,all.findIndex(r => r.key === selected)) : offset
      return {repos:all.slice(start,start+limit),offset:start,total:all.length,revision:'r'}
    }
  })})
  h.api.storageSet = async (key,value) => {storage[key]=value}
  return h
}

test('A bound worktree restricts browsing to its own directory', async () => {
  const h = projectFixture('dev', 'A')
  await h.controller.loadAll()
  await h.controller.selectTarget('a')
  assert.equal(h.getState().workspaceId,'dev')
  assert.deepEqual(actionCalls(h,'repos.scan').map(c=>c.input.workspaceId),['dev'])
})

test('Multi-project Bots start in the default project, scope repository searches to the active worktree and preserve selection on refresh', async () => {
  const h = projectFixture()
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId,'b')
  const page = await h.controller.loadRepoPage({query:'nested',offset:0,limit:10})
  assert.deepEqual(page.repos.map(r=>r.key),['nested'])
  await h.controller.switchRepo('nested',page.repos[0])
  assert.equal(h.getState().repoKey,'nested')
  await h.controller.selectTarget('dev')
  assert.equal(h.getState().workspaceId,'dev')
  assert.equal(h.getState().repoKey,'')
  assert.equal(h.getState().commits[0].sha,'commit-dev')
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId,'dev')
  assert.equal(actionCalls(h,'repos.scan').some(c=>c.input.workspaceId === 'a'),false)
})

test('An unavailable default Bot project does not select the first project', async () => {
  const h = projectFixture(null, 'missing')
  await h.controller.loadAll()
  assert.equal(h.getState().workspaceId,null)
  assert.deepEqual(actionCalls(h,'repos.scan'),[])
})

test('Bot worktree filtering does not scan repositories in other worktrees', async () => {
  const h = projectFixture()
  await h.controller.loadAll()
  const page = query => h.controller.loadTargetPage({query,offset:0,limit:10})
  const rows = (await page('甲')).items
  assert.equal(rows[0].header,true)
  assert.deepEqual(rows.slice(1).map(r=>r.workspaceId),['a','dev'])
  assert.deepEqual((await page('dev')).items.slice(1).map(r=>r.workspaceId),['dev'])
  assert.equal((await page('main')).total,5)
  const primary = (await page('main worktree')).items.filter(r=>!r.header)
  assert.deepEqual(primary.map(r=>r.badges),[['Main'],['Main']])
  assert.equal((await page('nested')).total,0)
  assert.deepEqual([...new Set(actionCalls(h,'repos.scan').map(c=>c.input.workspaceId))],['b'])
})

test('Branch labels distinguish worktrees with identical branches and preserve worktree and repository search', async () => {
  const h = projectFixture(null, 'B', 'zh')
  await h.controller.loadAll()
  const page = query => h.controller.loadTargetPage({query,offset:0,limit:10})
  const rows = (await page('demo')).items
  assert.deepEqual(rows.map(r=>r.label),['甲','main','main','乙','main'])
  assert.deepEqual(rows.map(r=>r.badges ?? []),[[],['主树'],[],['默认'],['主树']])
  const dev = (await page('dev')).items[1]
  assert.equal(dev.value,'dev')
  assert.equal(dev.title,'dev · main · demo')
  assert.equal(rows[1].title,'a · main · demo · 主树')
  assert.equal((await page('主树')).total,4)
  assert.equal((await page('乙')).items[1].value,'b')
})

test('项目组间距索引按完整搜索结果计算，分页与定位不插入空白选项', async () => {
  const h = projectFixture()
  await h.controller.loadAll()
  const page = (overrides) => h.controller.loadTargetPage({query:'',offset:0,limit:2,...overrides})
  const tail = await page({offset:3})
  assert.equal(tail.total,5)
  assert.deepEqual(tail.headers,[0,3])
  assert.deepEqual(tail.items.map(row=>row.value),['project:B','b'])
  const selected = await page({selected:'b'})
  assert.equal(selected.offset,4)
  assert.deepEqual(selected.headers,[0,3])
  const single = await page({query:'乙'})
  assert.deepEqual(single.headers,[0])
  assert.equal(single.total,2)
})
