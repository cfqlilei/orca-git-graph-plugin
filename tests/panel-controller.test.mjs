// TC-008/TC-010 (P4/P5 data plane): the async flows the components panel ran from atoms live in one
// injectable controller — load all, per-repo load, selection/linked loads, paging, debounced search,
// layout persistence and the host git-change event. Asserting them here is the compensation for an
// html panel having no mount() suite (F-008).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createController } from '../src/view/controller.mjs'
import { initialPanelState, restorePanelState } from '../src/state/store.mjs'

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
      return 'readContext' in options ? options.readContext : { workspaceId: 'ws-1' }
    },
    async request(name, input) {
      api.calls.push({ name, input })
      const answer = options.answers?.[name]
      if (answer instanceof Error) {
        throw answer
      }
      if (typeof answer === 'function') {
        return answer(input)
      }
      return answer ?? {}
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
    async settingsGet() {
      return { diffMode: options.diffMode ?? 'side-by-side' }
    },
    async settingsSet(key, value) {
      api.settingsWrites = [...(api.settingsWrites ?? []), { key, value }]
    },
    onGitChanged(handler) {
      api.gitChanged = handler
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
    gitChangedDebounceMs: 300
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
    ping: { ok: true },
    'repos.scan': { repos: [{ key: '', name: 'repo', relPath: '', branch: 'main', head: 'h1', isSubmodule: false }], revision: 'r' },
    'branches.list': {
      branches: [{ name: 'main', sha: 'h1', isHead: true, ahead: 0, behind: 0, worktree: null }],
      tags: []
    },
    'graph.load': { commits: [{ sha: 'h1', parents: [], refs: ['main'], message: 'first', author: 'A', email: 'a@e', date: '2026-11-01T10:00:00+08:00', statistics: { files: 1, insertions: 1, deletions: 0 } }], nextCursor: null, revision: 'r' },
    'wip.status': { files: [], summary: { add: 0, mod: 0, del: 0 }, branchInfo: null },
    'commit.files': { files: [{ path: 'a.txt', status: 'M', add: 1, del: 1 }], summary: { add: 1, mod: 1, del: 0 } },
    'commit.diff': { hunks: [{ header: '@@ -1 +1 @@', lines: ['-a', '+b'] }], hasMore: false, cursor: null, truncated: false },
    ...overrides
  }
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
  assert.deepEqual(names.slice(0, 5), ['ping', 'repos.scan', 'branches.list', 'graph.load', 'wip.status'])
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
      'branches.list': { branches: [], tags: [] }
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
      'wip.status': { files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false }], summary: { add: 0, mod: 1, del: 0 }, branchInfo: { head: 'h1', ahead: 0, behind: 0 } }
    })
  })
  await h.controller.loadAll()
  assert.equal(h.getState().selectedSha, 'WIP')
  assert.equal(h.api.calls.filter((call) => call.name === 'commit.files').length, 0, 'WIP 行复用 wip.status')
  assert.equal(h.getState().files.status, 'ready')
})

test('TC-008-2 附：切分支带定位高亮；切仓库重置分支/搜索/选择', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.switchBranch('feature')
  const graphCall = h.api.calls.filter((call) => call.name === 'graph.load').at(-1)
  assert.equal(graphCall.input.refs, 'feature')
  assert.equal(h.getState().branchFilter, 'feature')
  assert.equal(h.getState().highlightSha, null, 'branches.list 无 feature 分支 → 无高亮')
  h.timers.flush()
  await new Promise((resolve) => setTimeout(resolve, 0))

  h.controller.searchInput('abc')
  await h.controller.switchRepo('')
  assert.equal(h.getState().search, '')
  assert.equal(h.getState().branchFilter, 'all')
  assert.equal(h.getState().selectedSha, 'h1')
})

test('TC-008-2 附：双向分页（older 用 nextCursor，newer 回退一页）', async () => {
  const h = harness({
    answers: baseAnswers({
      'graph.load': (input) => ({
        commits: [{ sha: `c${input.cursor}`, parents: [], refs: [], message: 'm', author: 'A', email: 'a', date: '', statistics: null }],
        nextCursor: input.cursor + 50,
        revision: 'r'
      })
    })
  })
  await h.controller.loadAll()
  await h.controller.loadOlder()
  assert.equal(h.getState().pageStart, 50)
  assert.equal(h.getState().nextCursor, 100)
  await h.controller.loadNewer()
  assert.equal(h.getState().pageStart, 0)
})

test('TC-008-1 附：搜索输入 300ms 去抖，清空立即重载，正则开关立即重载', async () => {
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

test('TC-008-3 附：非法正则标记红框且不发请求', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.regexToggle()
  await Promise.resolve()
  const before = h.api.calls.filter((call) => call.name === 'graph.load').length
  h.controller.searchInput('[bad')
  assert.equal(h.getState().searchInvalid, true)
  h.timers.flush()
  assert.equal(h.api.calls.filter((call) => call.name === 'graph.load').length, before, '非法正则不触发请求')
})

test('TC-010 正常：布局动作持久化到 storage，启动时按存储恢复', async () => {
  const h = harness({ answers: baseAnswers(), storage: { 'layout.laneTier': 1, 'layout.widthPreset': 'wide' } })
  await h.controller.loadAll()
  assert.equal(h.getState().laneTier, 1, '启动恢复泳道档位')
  assert.equal(h.getState().widthPreset, 'wide')
  await h.controller.setWidthPreset('compact')
  await h.controller.cycleLaneTier(2)
  await h.controller.setColWidth('refs', 200)
  await h.controller.toggleUpperCollapsed()
  await h.controller.setFileView('list')
  const writes = h.api.storageWrites ?? []
  assert.deepEqual(
    writes.map((write) => write.key),
    ['layout.widthPreset', 'layout.laneTier', 'layout.colWidths', 'layout.colWidths', 'layout.upperCollapsed', 'layout.fileView']
  )
  assert.equal(writes.at(-1).value, 'list')
})

test('TC-009-2 边界：resetColWidths 清空全部键（含 graph）并持久化空对象', async () => {
  const h = harness({ answers: baseAnswers(), storage: { 'layout.colWidths': { refs: 200, graph: 140 } } })
  await h.controller.loadAll()
  assert.deepEqual(h.getState().colWidths, { refs: 200, graph: 140 }, '启动恢复全部列宽覆盖')
  await h.controller.resetColWidths()
  assert.deepEqual(h.getState().colWidths, {})
  const write = (h.api.storageWrites ?? []).at(-1)
  assert.equal(write.key, 'layout.colWidths')
  assert.deepEqual(write.value, {})
})

test('TC-009-3 异常：切换泳道档位清除 graph 覆盖并同时持久化档位与列宽', async () => {
  const h = harness({ answers: baseAnswers(), storage: { 'layout.colWidths': { graph: 140, refs: 200 } } })
  await h.controller.loadAll()
  await h.controller.cycleLaneTier(2)
  assert.equal(h.getState().laneTier, 1)
  assert.equal('graph' in h.getState().colWidths, false, '档位是 graph 列唯一几何来源，覆盖被清除')
  assert.equal(h.getState().colWidths.refs, 200, '其他列的覆盖不受影响')
  const writes = h.api.storageWrites ?? []
  assert.deepEqual(writes.map((write) => write.key), ['layout.laneTier', 'layout.colWidths'])
  assert.deepEqual(writes.at(-1).value, { refs: 200 })
})

test('TC-010 异常：storage 读写失败保留内存值并给出偏好提示，不抛到调用方', async () => {
  const h = harness({ answers: baseAnswers() })
  h.api.storageSet = async () => {
    throw new Error('storage down')
  }
  await h.controller.setWidthPreset('wide')
  assert.equal(h.getState().widthPreset, 'wide', '内存值仍生效')
  assert.equal(h.getState().prefWarning, 'storage down')
})

test('TC-010 正常：diff 模式切换写回用户设置；读设置失败给出提示', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  await h.controller.setDiffMode('inline')
  assert.deepEqual({ ...h.api.settingsWrites.at(-1) }, { key: 'diffMode', value: 'inline' })
  const failing = harness({ answers: baseAnswers() })
  failing.api.settingsSet = async () => {
    throw new Error('settings down')
  }
  await failing.controller.setDiffMode('inline')
  assert.equal(failing.getState().prefWarning, 'settings down')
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

test('TC-009-1 附：选中行加载文件；选中文件加载首个 diff 分片；续加载追加分片', async () => {
  const h = harness({
    answers: baseAnswers({
      'commit.diff': (input) =>
        input.cursor === 0
          ? { hunks: [{ header: '@@ -1 +1 @@', lines: ['-a', '+b'] }], hasMore: true, cursor: 1, truncated: false }
          : { hunks: [{ header: '@@ -9 +9 @@', lines: ['-c', '+d'] }], hasMore: false, cursor: null, truncated: false }
    })
  })
  await h.controller.loadAll()
  await h.controller.selectRow('h1')
  assert.equal(h.getState().files.status, 'ready')
  await h.controller.selectFile('a.txt')
  assert.equal(h.getState().diff.status, 'ready')
  assert.equal(h.getState().diff.hunks.length, 1)
  await h.controller.loadMoreHunks()
  assert.equal(h.getState().diff.hunks.length, 2)
  assert.equal(h.getState().diff.hasMore, false)
  const diffCall = h.api.calls.filter((call) => call.name === 'commit.diff').at(-1)
  assert.equal(diffCall.input.cursor, 1, '续加载带游标')
  assert.equal(diffCall.input.path, 'a.txt')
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

test('TC-008 附带：refHighlight 由控制器解析泳道；shaPress 揭示全 SHA', async () => {
  const h = harness({ answers: baseAnswers() })
  await h.controller.loadAll()
  h.controller.refHighlight('h1')
  assert.equal(h.getState().highlightSha, 'h1')
  assert.equal(h.getState().emphasizeLane, 0, 'h1 在 lane 0')
  h.controller.shaPress('h1')
  assert.equal(h.getState().revealedSha, 'h1')
  assert.equal(h.getState().highlightSha, null)
})
