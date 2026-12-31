// TC-004 integration part: worker entry handler registration and host routing (a fake orca host
// drives activate; the host is the only data source). Target: worker/main.mjs#activate
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import activate from '../worker/main.mjs'
import { createCannedGitHost } from './host-fixture.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHA1 = 'a'.repeat(40)
const SHA2 = 'b'.repeat(40)

/**
 * Build a fake orca host object: records handlers registered via handle, callable directly by tests.
 * @param {{answers?: Record<string, unknown>, hasGit?: boolean, apiMinor?: number}} options canned host answers
 */
function fakeOrca(options = {}) {
  /** @type {Map<string, Function>} */
  const handlers = new Map()
  const posted = []
  const logs = []
  const { host, calls } = createCannedGitHost(options.answers ?? {})
  const orca = {
    handlers,
    posted,
    logs,
    hostCalls: calls,
    api: { major: 1, minor: options.apiMinor ?? 19 },
    panels: {
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      },
      post(event, payload) {
        posted.push({ event, payload })
      }
    },
    events: {
      on() {
        return { dispose: () => undefined }
      }
    },
    host: {
      call: host.call,
      has: (method) => (options.hasGit === false ? false : host.has(method))
    },
    log(message) {
      logs.push(String(message))
    }
  }
  return orca
}

/** The request context Orca passes to a panel handler. */
const ctx = { panel: { id: 'p' }, signal: undefined }

/** Host answers covering one repository on main with two commits. */
function baseAnswers(overrides = {}) {
  return {
    // A full host: the four write methods exist, so the panel keeps its write entries.
    'git.fetch': { ok: true },
    'git.pull': { ok: true },
    // The staging surface (host API 1.16): the panel probes it separately from the write surface.
    'git.stage': { ok: true },
    'git.unstage': { ok: true },
    'git.discard': { ok: true },
    // The commit surface (host API 1.17, DP-20261208-02): ping.commit follows git.commit, and the
    // generation read rides the same probe.
    'git.commit': { ok: true, sha: SHA2 },
    'git.generateCommitMessage': { success: true, message: 'fixture message' },
    'git.repoPage': {
      items: [{ relPath: '', name: 'root', branch: 'main', head: SHA2 }],
      revision: 'r1', total: 1, offset: 0
    },
    'git.branchPage': {
      items: [
        { name: 'main', sha: SHA2, isHead: true, pushed: true, worktree: true },
        { name: 'feat', sha: SHA1, isHead: false, pushed: false, worktree: false }
      ],
      revision: 'r1', total: 2, offset: 0
    },
    'git.graphContext': { branch: 'main', head: SHA2, tags: ['v1'], branches: [], upstreamSha: SHA2, mainlineSha: SHA2 },
    'git.history': {
      commits: [
        { sha: SHA2, parents: [SHA1], author: 'alice', timestamp: 0, subject: 'second', refs: ['main'] },
        { sha: SHA1, parents: [], author: 'bob', timestamp: 0, subject: 'first', refs: [] }
      ],
      hasMore: false
    },
    'git.status': {
      entries: [{ path: 'a.txt', status: 'modified', area: 'unstaged', oldPath: null, added: 1, removed: 0 }],
      head: SHA2,
      branch: 'main',
      upstream: { hasUpstream: true, upstreamName: 'origin/main', ahead: 2, behind: 1 }
    },
    'git.commitFiles': {
      entries: [{ path: 'a.txt', status: 'modified', oldPath: null, added: 1, removed: 0 }]
    },
    'editor.openDiff': { opened: true },
    ...overrides
  }
}

/** Activate the worker over one fake host. */
async function activated(options = {}) {
  const orca = fakeOrca(options)
  await activate(orca)
  return orca
}

test('TC-004-1 正常：九个处理器全部注册（ping/repos.scan/branches.list/graph.load/commit.files/file.openDiff/wip.status/workspace.location/repo.remote）', async () => {
  const orca = await activated({ answers: baseAnswers() })
  for (const name of [
    'ping',
    'repos.scan',
    'branches.list',
    'graph.load',
    'commit.files',
    'file.openDiff',
    'wip.status',
    'workspace.location',
    'repo.remote',
    'files.stage',
    'files.unstage',
    'files.discard',
    'commit.create',
    'commit.generateMessage'
  ]) {
    assert.ok(orca.handlers.has(name), `${name} 处理器应已注册`)
  }
})

test('TC-007-2 边界：ping 报告宿主能力（无 git.history 时 ok=false，不抛错）', async () => {
  const capable = await activated({ answers: baseAnswers() })
  assert.deepEqual(await capable.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: true,
    write: true,
    fetchRepository: false,
    stage: true,
    commit: true
  })
  const old = await activated({ answers: baseAnswers(), hasGit: false })
  // hasGit:false hides every host method, so the write surface is missing too.
  assert.deepEqual(await old.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: false,
    write: false,
    fetchRepository: false,
    stage: false,
    commit: false
  })
})

test('TC-004-1 正常：minor=19 时 ping ok，graph.load 默认不请求统计', async () => {
  const orca = await activated({ answers: baseAnswers(), apiMinor: 19 })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: true,
    write: true,
    fetchRepository: false,
    stage: true,
    commit: true
  })
  await orca.handlers.get('graph.load')({ workspaceId: 'ws-1', repoKey: '', limit: 50 }, ctx)
  const history = orca.hostCalls.find((item) => item.method === 'git.history')
  assert.equal('includeStatistics' in history.params, false, '变更列不可见时不请求每提交统计')
})

// ---- DP-20261130-03 (REQ-005): the statistics request follows the change-column visibility ----

test('TC-005-1 正常：input.includeStatistics === true 时宿主调用带 includeStatistics', async () => {
  const orca = await activated({ answers: baseAnswers() })
  await orca.handlers.get('graph.load')({ workspaceId: 'ws-1', repoKey: '', limit: 50, includeStatistics: true }, ctx)
  const history = orca.hostCalls.find((item) => item.method === 'git.history')
  assert.equal(history.params.includeStatistics, true)
})

test('TC-005-2 边界：未传或 false 时宿主调用不带该参数', async () => {
  for (const input of [
    { workspaceId: 'ws-1', repoKey: '', limit: 50 },
    { workspaceId: 'ws-1', repoKey: '', limit: 50, includeStatistics: false }
  ]) {
    const orca = await activated({ answers: baseAnswers() })
    await orca.handlers.get('graph.load')(input, ctx)
    const history = orca.hostCalls.find((item) => item.method === 'git.history')
    assert.equal('includeStatistics' in history.params, false)
  }
})

test('TC-005-3 异常：非法值按未传处理（只有布尔 true 打开统计）', async () => {
  for (const value of ['true', 1, null, {}, []]) {
    const orca = await activated({ answers: baseAnswers() })
    await orca.handlers.get('graph.load')({ workspaceId: 'ws-1', repoKey: '', limit: 50, includeStatistics: value }, ctx)
    const history = orca.hostCalls.find((item) => item.method === 'git.history')
    assert.equal('includeStatistics' in history.params, false)
  }
})

test('TC-004-2 边界：minor=11 时 ping ok=false，不发送任何 graph 请求', async () => {
  const orca = await activated({ answers: baseAnswers(), apiMinor: 11 })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: false,
    write: true,
    fetchRepository: false,
    stage: true,
    commit: true
  })
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-004-3 异常：minor=12 但宿主缺 git.history 时 ping ok=false，不抛错', async () => {
  const orca = await activated({ answers: baseAnswers(), hasGit: false, apiMinor: 12 })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: false,
    write: false,
    fetchRepository: false,
    stage: false,
    commit: false
  })
})

// ---- DP-20261208-01 (REQ-011): the staging capability is probed apart from the write surface ----

test('TC-012-1 正常：宿主有 git.stage 时 ping 报 stage=true', async () => {
  const orca = await activated({ answers: baseAnswers() })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: true,
    write: true,
    fetchRepository: false,
    stage: true,
    commit: true
  })
})

test('TC-012-2 边界：有 git.fetch 无 git.stage 时 ok/write 保留、stage=false', async () => {
  const answers = baseAnswers()
  delete answers['git.stage']
  delete answers['git.unstage']
  delete answers['git.discard']
  const orca = await activated({ answers })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: true,
    write: true,
    fetchRepository: false,
    stage: false,
    commit: true
  })
  // The older host refuses before the host is called at all
  await assert.rejects(
    () => orca.handlers.get('files.stage')({ workspaceId: 'ws-1', repoKey: '', paths: ['a.txt'] }, ctx),
    /staging/
  )
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-012-3 异常：宿主全缺时 ping ok=false 且 stage=false，不发任何读请求', async () => {
  const orca = await activated({ answers: baseAnswers(), hasGit: false })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: false,
    write: false,
    fetchRepository: false,
    stage: false,
    commit: false
  })
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-004-1 正常：repos.scan 走 git.repoPage，repoKey 取 relPath', async () => {
  const orca = await activated({
    answers: baseAnswers({
      'git.repoPage': {
        items: [
          { relPath: '', name: 'root', branch: 'main', head: SHA2 },
          { relPath: 'sub', name: 'sub', branch: null, head: null }
        ],
        revision: 'r1', total: 2, offset: 0
      }
    })
  })
  const result = await orca.handlers.get('repos.scan')({ workspaceId: 'ws-1', query: '', offset: 0, limit: 10 }, ctx)
  assert.deepEqual(orca.hostCalls, [{ method: 'git.repoPage', params: { workspaceId: 'ws-1', query: '', offset: 0, limit: 10 } }])
  assert.deepEqual(result.repos.map((repo) => repo.key), ['', 'sub'])
  assert.equal(result.revision, 'r1')
})

test('异常：请求缺少 workspaceId 时抛错且不发 host 调用（不兜底）', async () => {
  const orca = await activated({ answers: baseAnswers() })
  await assert.rejects(() => orca.handlers.get('repos.scan')({}, ctx), /workspaceId/)
  await assert.rejects(
    () => orca.handlers.get('repos.scan')({ workspaceId: '', repoKey: '' }, ctx),
    /workspaceId/
  )
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-004-1 正常：graph.load 走 git.history，cursor→skip、limit 透传、all 映射为 all', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const page = await orca.handlers.get('graph.load')({ workspaceId: 'ws-1', repoKey: '', cursor: 50, limit: 50 }, ctx)
  const call = orca.hostCalls.find((item) => item.method === 'git.history')
  assert.deepEqual(call.params, { workspaceId: 'ws-1', repo: '', limit: 50, refs: 'all', skip: 50 })
  assert.equal(page.commits.length, 2)
  assert.equal(page.nextCursor, null)
  assert.equal(page.revision, SHA2)
})

test('TC-004 主线选择不能限制提交历史范围或切换工作区', async () => {
  const orca = await activated({ answers: baseAnswers() })
  for (const refs of ['feat', 'current', 'all']) {
    await orca.handlers.get('graph.load')({ workspaceId: 'ws-1', repoKey: '', refs, limit: 50 }, ctx)
  }
  const history = orca.hostCalls.filter(item => item.method === 'git.history')
  assert.deepEqual(history.map(item => item.params.refs), ['all', 'all', 'all'])
  assert.equal(orca.hostCalls.some(item => item.method === 'git.switchBranch'), false)
})

test('TC-004-2 边界：搜索在 worker 内本地过滤，hasMore 与 nextCursor 按原始页长推进', async () => {
  const orca = await activated({ answers: baseAnswers({ 'git.history': { commits: baseAnswers()['git.history'].commits, hasMore: true } }) })
  const page = await orca.handlers.get('graph.load')(
    { workspaceId: 'ws-1', repoKey: '', cursor: 0, limit: 2, search: { text: 'first', caseSensitive: false, fields: ['message'] } },
    ctx
  )
  assert.equal(page.commits.length, 1)
  assert.equal(page.commits[0].sha, SHA1)
  assert.equal(page.nextCursor, 2)
})

test('TC-005-1 正常：branches.list 走 git.branchPage，分支项投影 name/sha/isHead/pushed/worktree', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const result = await orca.handlers.get('branches.list')({ workspaceId: 'ws-1', repoKey: '', query: '', offset: 0, limit: 10 }, ctx)
  assert.deepEqual(orca.hostCalls.map((item) => item.method), ['git.branchPage'])
  assert.deepEqual(result.branches, [
    { name: 'main', sha: SHA2, isHead: true, pushed: true, worktree: true },
    { name: 'feat', sha: SHA1, isHead: false, pushed: false, worktree: false }
  ])
  assert.equal(result.total, 2)
})

test('TC-005-2 边界：wip.status 走 git.status，返回结构不含 branchInfo', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const status = await orca.handlers.get('wip.status')({ workspaceId: 'ws-1', repoKey: '' }, ctx)
  assert.deepEqual(orca.hostCalls, [{ method: 'git.status', params: { workspaceId: 'ws-1', repo: '' } }])
  assert.deepEqual(status, {
    files: [{ path: 'a.txt', staged: null, unstaged: 'M', untracked: false, conflicted: false, stats: { unstaged: { add: 1, del: 0 } } }],
    summary: { add: 0, mod: 1, del: 0 },
    lineStats: { insertions: 1, deletions: 0 }
  })
})

// ---- DP-20261201-01 (REQ-001 / REQ-005 / REQ-006): footer workspace path and repository remotes ----

test('TC-001-1 正常：workspace.location 单次 readContext(includePath) 返回宿主解析的聚焦路径', async () => {
  const orca = await activated({
    apiMinor: 18,
    answers: baseAnswers({
      'workspace.readContext': { workspaceId: 'ws-2', branch: 'main', displayName: 'other', terminals: [], path: '/work/other' }
    })
  })
  const result = await orca.handlers.get('workspace.location')({}, ctx)
  assert.deepEqual(result, { path: '/work/other' })
  assert.deepEqual(orca.hostCalls, [{ method: 'workspace.readContext', params: { includePath: true } }])
})

test('TC-001-2 正常：远端配对工作区返回远端主机路径原样', async () => {
  const orca = await activated({
    apiMinor: 18,
    answers: baseAnswers({
      'workspace.readContext': { workspaceId: 'identity:wt2:local:i1', branch: 'main', displayName: 'wecrm-docs', terminals: [], path: '/srv/dev/wecrm-docs' }
    })
  })
  const result = await orca.handlers.get('workspace.location')({}, ctx)
  assert.deepEqual(result, { path: '/srv/dev/wecrm-docs' })
  assert.deepEqual(orca.hostCalls, [{ method: 'workspace.readContext', params: { includePath: true } }])
})

test('TC-001-3 边界：文件夹工作区返回文件夹路径', async () => {
  const orca = await activated({
    apiMinor: 18,
    answers: baseAnswers({
      'workspace.readContext': { workspaceId: 'folder:notes', branch: null, displayName: 'notes', terminals: [], path: '/work/notes' }
    })
  })
  const result = await orca.handlers.get('workspace.location')({}, ctx)
  assert.deepEqual(result, { path: '/work/notes' })
  assert.deepEqual(orca.hostCalls, [{ method: 'workspace.readContext', params: { includePath: true } }])
})

test('TC-001-3b 边界：文件夹项目工作区的 raw 路径型 id 同样返回宿主路径', async () => {
  const orca = await activated({
    apiMinor: 18,
    answers: baseAnswers({
      'workspace.readContext': { workspaceId: 'repo-1::/work/project', branch: null, displayName: 'project', terminals: [], path: '/work/project' }
    })
  })
  const result = await orca.handlers.get('workspace.location')({}, ctx)
  assert.deepEqual(result, { path: '/work/project' })
  assert.deepEqual(orca.hostCalls, [{ method: 'workspace.readContext', params: { includePath: true } }])
})

test('TC-001-4 异常：缺 path 或无聚焦上下文时抛错（不猜路径）', async () => {
  const noPath = await activated({
    apiMinor: 18,
    answers: baseAnswers({
      'workspace.readContext': { workspaceId: 'ws-2', branch: 'main', displayName: 'other', terminals: [] }
    })
  })
  await assert.rejects(() => noPath.handlers.get('workspace.location')({}, ctx), /no focused workspace path/)
  assert.deepEqual(noPath.hostCalls, [{ method: 'workspace.readContext', params: { includePath: true } }])

  const emptyPath = await activated({
    apiMinor: 18,
    answers: baseAnswers({
      'workspace.readContext': { workspaceId: 'ws-2', branch: 'main', displayName: 'other', terminals: [], path: '' }
    })
  })
  await assert.rejects(() => emptyPath.handlers.get('workspace.location')({}, ctx), /no focused workspace path/)

  const noContext = await activated({
    apiMinor: 18,
    answers: baseAnswers({ 'workspace.readContext': null })
  })
  await assert.rejects(() => noContext.handlers.get('workspace.location')({}, ctx), /no focused workspace path/)
  assert.deepEqual(noContext.hostCalls, [{ method: 'workspace.readContext', params: { includePath: true } }])
})

test('TC-001-5 异常：旧宿主 minor=17 时显式拒绝', async () => {
  const orca = await activated({
    apiMinor: 17,
    answers: baseAnswers({
      'workspace.readContext': { workspaceId: 'ws-2', branch: 'main', displayName: 'other', terminals: [], path: '/work/other' }
    })
  })
  await assert.rejects(
    () => orca.handlers.get('workspace.location')({}, ctx),
    /host does not support workspace path/
  )
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-004-1 正常：repo.remote 把 workspaceId/repo 转发给 git.remotes 并返回远端列表', async () => {
  const remotes = [
    { name: 'origin', url: 'git@example.com:me/repo.git' },
    { name: 'upstream', url: 'https://example.com/team/repo.git' }
  ]
  const orca = await activated({ answers: baseAnswers({ 'git.remotes': { remotes } }) })
  const result = await orca.handlers.get('repo.remote')({ workspaceId: 'ws-1', repoKey: 'pkg/sub' }, ctx)
  assert.deepEqual(result, { remotes })
  assert.deepEqual(orca.hostCalls, [{ method: 'git.remotes', params: { workspaceId: 'ws-1', repo: 'pkg/sub' } }])
})

test('TC-006-1 正常：宿主无 git.remotes 能力时返回空列表且不调用宿主', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const result = await orca.handlers.get('repo.remote')({ workspaceId: 'ws-1', repoKey: '' }, ctx)
  assert.deepEqual(result, { remotes: [] })
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-006-3 异常：repo.remote 缺 workspaceId/repoKey 时抛错且不调用宿主', async () => {
  const orca = await activated({ answers: baseAnswers({ 'git.remotes': { remotes: [] } }) })
  await assert.rejects(() => orca.handlers.get('repo.remote')({ repoKey: '' }, ctx), /workspaceId/)
  await assert.rejects(() => orca.handlers.get('repo.remote')({ workspaceId: 'ws-1' }, ctx), /repoKey/)
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-004-1 正常：commit.files 走 git.commitFiles；WIP 走 git.status', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const files = await orca.handlers.get('commit.files')({ workspaceId: 'ws-1', repoKey: '', sha: SHA2 }, ctx)
  assert.deepEqual(orca.hostCalls.at(-1), {
    method: 'git.commitFiles',
    params: { workspaceId: 'ws-1', repo: '', sha: SHA2 }
  })
  assert.deepEqual(files.files, [{ path: 'a.txt', status: 'M', add: 1, del: 0 }])
  const wip = await orca.handlers.get('commit.files')({ workspaceId: 'ws-1', repoKey: '', sha: 'WIP' }, ctx)
  assert.equal(orca.hostCalls.at(-1).method, 'git.status')
  assert.deepEqual(wip.files, [{ path: 'a.txt', status: 'M', add: 1, del: 0, conflicted: false }])
})

test('TC-004-3 异常：host 返回 unavailable 原样抛给面板（不本地重试）', async () => {
  const unavailable = Object.assign(new Error('this workspace lives on an SSH host'), { code: 'unavailable' })
  const orca = await activated({ answers: baseAnswers({ 'git.history': unavailable }) })
  await assert.rejects(
    () => orca.handlers.get('graph.load')({ workspaceId: 'ws-1', repoKey: '' }, ctx),
    (error) => error === unavailable
  )
  assert.equal(orca.hostCalls.filter((item) => item.method === 'git.history').length, 1)
})

test('TC-004-1 正常：worker 不再向面板推送 graph.changed', async () => {
  const orca = await activated({ answers: baseAnswers() })
  await orca.handlers.get('repos.scan')({ workspaceId: 'ws-1', query: '', offset: 0, limit: 10 }, ctx)
  await orca.handlers.get('graph.load')({ workspaceId: 'ws-1', repoKey: '' }, ctx)
  assert.deepEqual(orca.posted, [])
})

test('TC-004 门禁：worker/ 与 src/ 不含本地 git 执行与 fs 监听', () => {
  // `workspace.location` resolves the focused workspace path through the host's
  // `workspace.readContext` with `includePath` (host API 1.18). Local git execution and fs
  // watching stay forbidden.
  const forbidden = [/child_process/, /execFile\s*\(/, /spawn\s*\(/, /fs\.watch/, /watchFile\s*\(/]
  const offenders = []
  /** Every .mjs/.mts/.ts/.tsx file under dir (recursive). */
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) {
        walk(full)
      } else if (/\.(mjs|mts|ts|tsx)$/.test(entry)) {
        files.push(full)
      }
    }
  }
  const files = []
  walk(join(repoRoot, 'worker'))
  walk(join(repoRoot, 'src'))
  for (const file of files) {
    if (file.endsWith('.test.tsx')) {
      continue
    }
    // The Chinese-residue suite writes probe files into these folders and removes them again; a
    // probe that vanished between the listing and this read is not production code.
    if (file.includes('__tc10') || file.startsWith(join(repoRoot, 'src', '__'))) {
      continue
    }
    readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (forbidden.some((pattern) => pattern.test(line))) {
        offenders.push(`${file.slice(repoRoot.length + 1)}:${index + 1}`)
      }
    })
  }
  assert.deepEqual(offenders, [], `生产代码不应本地执行 git 或监听文件：${offenders.join(', ')}`)
})

// ---- DP-20261201-11 (REQ-013): the four write handlers on the workspace root repository ----

test('TC-006-1 正常：repo.fetch / repo.pull 路由到 git.fetch / git.pull', async () => {
  const orca = await activated({
    answers: baseAnswers({ 'git.fetch': { ok: true }, 'git.pull': { ok: true } })
  })
  const fetched = await orca.handlers.get('repo.fetch')({ workspaceId: 'ws-1', repoKey: '' }, ctx)
  assert.deepEqual(fetched, { ok: true })
  assert.deepEqual(orca.hostCalls.at(-1), { method: 'git.fetch', params: { workspaceId: 'ws-1' } })
  const pulled = await orca.handlers.get('repo.pull')({ workspaceId: 'ws-1', repoKey: '' }, ctx)
  assert.deepEqual(pulled, { ok: true })
  assert.deepEqual(orca.hostCalls.at(-1), { method: 'git.pull', params: { workspaceId: 'ws-1' } })
})

test('TC-006-1 正常：branch.create 带 name 与完整 startPoint，branch.switch 带 name', async () => {
  const startPoint = 'c'.repeat(40)
  const orca = await activated({
    answers: baseAnswers({
      'git.createBranch': { ok: true, branch: 'feat' },
      'git.switchBranch': { ok: true, branch: 'main' }
    })
  })
  const created = await orca.handlers.get('branch.create')(
    { workspaceId: 'ws-1', repoKey: '', name: 'feat', startPoint },
    ctx
  )
  assert.deepEqual(created, { ok: true, branch: 'feat' })
  assert.deepEqual(orca.hostCalls.at(-1), {
    method: 'git.createBranch',
    params: { workspaceId: 'ws-1', name: 'feat', startPoint }
  })
  const switched = await orca.handlers.get('branch.switch')({ workspaceId: 'ws-1', repoKey: '', name: 'main' }, ctx)
  assert.deepEqual(switched, { ok: true, branch: 'main' })
  assert.deepEqual(orca.hostCalls.at(-1), {
    method: 'git.switchBranch',
    params: { workspaceId: 'ws-1', name: 'main' }
  })
})

test('TC-006-1 正常：四个写处理器全部注册', async () => {
  const orca = await activated({ answers: baseAnswers() })
  for (const name of ['repo.fetch', 'repo.pull', 'branch.create', 'branch.switch']) {
    assert.ok(orca.handlers.has(name), `${name} 处理器应已注册`)
  }
})

test('子仓库获取使用专用宿主方法，保留相对键，其他写操作拒绝', async () => {
  const orca = await activated({ answers: baseAnswers({ 'git.fetchRepository': { ok: true } }) })
  const input = { workspaceId: 'ws-1', repoKey: 'source/xTrust' }
  assert.equal((await orca.handlers.get('ping')(input, ctx)).fetchRepository, true)
  assert.deepEqual(await orca.handlers.get('repo.fetch')(input, ctx), { ok: true })
  await assert.rejects(() => orca.handlers.get('repo.pull')(input, ctx), /root repository/)
  assert.deepEqual(orca.hostCalls, [
    { method: 'git.fetchRepository', params: { workspaceId: 'ws-1', repo: 'source/xTrust' } }
  ])
})

test('TC-006-2 边界：旧宿主 repoKey 非根仓库时拒绝且不调用宿主', async () => {
  const orca = await activated({
    answers: baseAnswers({ 'git.fetch': { ok: true }, 'git.createBranch': { ok: true, branch: 'feat' } })
  })
  await assert.rejects(
    () => orca.handlers.get('repo.fetch')({ workspaceId: 'ws-1', repoKey: 'sub' }, ctx),
    /root repository/
  )
  await assert.rejects(
    () =>
      orca.handlers.get('branch.create')(
        { workspaceId: 'ws-1', repoKey: 'sub', name: 'feat', startPoint: 'c'.repeat(40) },
        ctx
      ),
    /root repository/
  )
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-006-2 边界：缺少 workspaceId、name 或 startPoint 时拒绝且不调用宿主', async () => {
  const orca = await activated({ answers: baseAnswers() })
  await assert.rejects(() => orca.handlers.get('repo.fetch')({ repoKey: '' }, ctx), /workspaceId/)
  await assert.rejects(
    () => orca.handlers.get('branch.create')({ workspaceId: 'ws-1', repoKey: '', name: 'feat' }, ctx),
    /startPoint/
  )
  await assert.rejects(
    () => orca.handlers.get('branch.switch')({ workspaceId: 'ws-1', repoKey: '', name: '  ' }, ctx),
    /name/
  )
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-006-3 异常：宿主拒绝时错误向上抛出，不被吞掉', async () => {
  const refusal = Object.assign(new Error('worktree has uncommitted changes'), { code: 'action_failed' })
  const orca = await activated({ answers: baseAnswers({ 'git.fetch': refusal }) })
  await assert.rejects(
    () => orca.handlers.get('repo.fetch')({ workspaceId: 'ws-1', repoKey: '' }, ctx),
    (error) => error === refusal
  )
  assert.equal(orca.hostCalls.length, 1)
})

test('TC-006-3 边界：宿主有读能力但没有写方法时，写处理器拒绝且不调用宿主', async () => {
  // Same host, one difference: the write methods are absent, as on a build before host API 1.15.
  const answers = baseAnswers()
  delete answers['git.fetch']
  delete answers['git.pull']
  const orca = await activated({ answers })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: true,
    write: false,
    fetchRepository: false,
    stage: true,
    commit: true
  })
  await assert.rejects(
    () => orca.handlers.get('repo.fetch')({ workspaceId: 'ws-1', repoKey: '' }, ctx),
    /does not offer Git write actions/
  )
  assert.deepEqual(orca.hostCalls, [], '拒绝发生在调用宿主之前')
})

// ---- DP-20261208-02 (REQ-015 / REQ-018 / REQ-022): the commit surface on the worker ----

test('TC-023-1 正常：宿主有 git.commit 时 ping 报 commit=true', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const ping = await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx)
  assert.equal(ping.commit, true)
})

test('TC-023-2 边界：有 git.stage 无 git.commit 时 stage=true、commit=false，提交处理器先拒绝', async () => {
  const answers = baseAnswers()
  delete answers['git.commit']
  delete answers['git.generateCommitMessage']
  const orca = await activated({ answers })
  assert.deepEqual(await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx), {
    ok: true,
    write: true,
    fetchRepository: false,
    stage: true,
    commit: false
  })
  await assert.rejects(
    () => orca.handlers.get('commit.create')({ workspaceId: 'ws-1', repoKey: '', message: 'feat: x' }, ctx),
    /does not offer Git commit/
  )
  await assert.rejects(
    () => orca.handlers.get('commit.generateMessage')({ workspaceId: 'ws-1', repoKey: '' }, ctx),
    /does not offer Git commit/
  )
  assert.deepEqual(orca.hostCalls, [], '拒绝发生在调用宿主之前')
})

test('TC-023-3 异常：宿主全缺时 ping ok=false 且 commit=false', async () => {
  const orca = await activated({ answers: baseAnswers(), hasGit: false })
  const ping = await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx)
  assert.equal(ping.ok, false)
  assert.equal(ping.commit, false)
})

test('TC-023-4 正常：commit.create 走 git.commit，信息 trim 后转发并原样返回宿主结果', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const result = await orca.handlers.get('commit.create')(
    { workspaceId: 'ws-1', repoKey: 'sub', message: '  feat: x  ' },
    ctx
  )
  assert.deepEqual(result, { ok: true, sha: SHA2 })
  assert.deepEqual(orca.hostCalls.at(-1), {
    method: 'git.commit',
    params: { workspaceId: 'ws-1', repo: 'sub', message: 'feat: x' }
  })
})

test('TC-023-5 异常：commit.create 校验信息与仓库键，非法请求不调用宿主', async () => {
  const orca = await activated({ answers: baseAnswers() })
  for (const message of ['', '   ', 'x'.repeat(4097)]) {
    await assert.rejects(
      () => orca.handlers.get('commit.create')({ workspaceId: 'ws-1', repoKey: '', message }, ctx),
      /message/
    )
  }
  await assert.rejects(() => orca.handlers.get('commit.create')({ repoKey: '', message: 'feat: x' }, ctx), /workspaceId/)
  await assert.rejects(
    () => orca.handlers.get('commit.create')({ workspaceId: 'ws-1', message: 'feat: x' }, ctx),
    /repoKey/
  )
  assert.deepEqual(orca.hostCalls, [])
})

test('TC-023-6 正常：commit.generateMessage 走 git.generateCommitMessage，结果原样返回', async () => {
  const orca = await activated({ answers: baseAnswers() })
  const result = await orca.handlers.get('commit.generateMessage')({ workspaceId: 'ws-1', repoKey: '' }, ctx)
  assert.deepEqual(result, { success: true, message: 'fixture message' })
  assert.deepEqual(orca.hostCalls.at(-1), {
    method: 'git.generateCommitMessage',
    params: { workspaceId: 'ws-1', repo: '' }
  })
})

test('分页能力缺失时拒绝加载，不调用整表接口', async () => {
  for (const method of ['git.repoPage', 'git.branchPage', 'git.graphContext']) {
    const answers = baseAnswers()
    delete answers[method]
    const orca = await activated({ answers })
    assert.equal((await orca.handlers.get('ping')({}, ctx)).ok, false)
    assert.deepEqual(orca.hostCalls, [])
  }
})

test('分页选择器转发窗口、检索条件和定位键，图页只查当前提交上下文', async () => {
  const page = { offset: 9, limit: 3, query: 'feat', revision: 'r' }
  const item = { name: 'feat', sha: SHA1, isHead: false, pushed: false, worktree: true }
  const orca = await activated({ apiMinor: 19, answers: baseAnswers({
    'git.repoPage': { items: [{ relPath: 'sub', name: 'sub', head: SHA1, branch: 'feat' }], total: 111, offset: 9, revision: 'r' },
    'git.branchPage': { items: [item], total: 42, offset: 9, revision: 'r' },
    'git.graphContext': { head: SHA2, branch: 'main', tags: [], branches: [item], upstreamSha: SHA1, mainlineSha: SHA1 }
  }) })
  const repos = await orca.handlers.get('repos.scan')({ workspaceId: 'w', ...page, selected: '' }, ctx)
  assert.equal(repos.total, 111)
  assert.equal(repos.repos[0].key, 'sub')
  const branches = await orca.handlers.get('branches.list')({ workspaceId: 'w', repoKey: 'sub', ...page }, ctx)
  assert.equal(branches.total, 42)
  assert.deepEqual(branches.branches, [item])
  const graph = await orca.handlers.get('graph.load')({ workspaceId: 'w', repoKey: 'sub', branch: 'feat' }, ctx)
  assert.deepEqual(graph.branches, [item])
  assert.equal(graph.upstreamSha, SHA1)
  assert.deepEqual(orca.hostCalls.map(({method}) => method), ['git.repoPage', 'git.branchPage', 'git.history', 'git.graphContext'])
  assert.deepEqual(orca.hostCalls[0].params, { workspaceId: 'w', ...page, selected: '' })
  assert.deepEqual(orca.hostCalls[1].params, { workspaceId: 'w', repo: 'sub', ...page })
  assert.deepEqual(orca.hostCalls[3].params, { workspaceId: 'w', repo: 'sub', shas: [SHA2, SHA1], reuseSnapshot: false, branch: 'feat' })
})

test('Bot 目录分页，页脚与写入使用同一个目标', async () => {
  const focus = 'folder:bot'
  const workspaceId = 'bot-git:scope'
  const orca = await activated({answers:baseAnswers({
    'workspace.botTargets': ({offset,selected}) => ({botId:'b',projectId:'p',targets:[],nextOffset:null,path:selected?'/selected':null,offset})
  })})
  const result = await orca.handlers.get('workspace.targets')({focus,offset:500},ctx)
  assert.equal(result.offset,500)
  assert.deepEqual(await orca.handlers.get('workspace.location')({focus,workspaceId},ctx),{path:'/selected'})
  await orca.handlers.get('repo.fetch')({workspaceId,repoKey:''},ctx)
  assert.deepEqual(orca.hostCalls.at(-1),{method:'git.fetch',params:{workspaceId}})
})
