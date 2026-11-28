// TC-004 integration part: worker entry handler registration and channel round trips (a fake orca
// host object drives activate). Target: worker/main.mjs#activate
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import activate from '../worker/main.mjs'
import { tmpRoot, cleanup, git, initRepo } from './helpers.mjs'

after(async () => {
  await cleanup()
})

/**
 * Build a fake orca host object: records handlers registered via handle, callable directly by tests.
 * @param {string} rootPath workspace root path returned by workspace.list
 */
function fakeOrca(rootPath) {
  /** @type {Map<string, Function>} */
  const handlers = new Map()
  const posted = []
  const logs = []
  const eventHandlers = new Map()
  const orca = {
    handlers,
    posted,
    logs,
    eventHandlers,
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
      on(event, handler) {
        eventHandlers.set(event, handler)
        return { dispose: () => eventHandlers.delete(event) }
      }
    },
    host: {
      async call(method) {
        assert.equal(method, 'workspace.list')
        return { workspaces: [{ id: 'ws-1', path: rootPath, branch: 'main', hostId: 'local' }], truncated: false }
      }
    },
    log(message) {
      logs.push(String(message))
    }
  }
  return orca
}

test('TC-004 集成：ping 通道往返返回工作树根路径', async () => {
  const root = await tmpRoot()
  const orca = fakeOrca(root)
  await activate(orca)
  assert.ok(orca.handlers.has('ping'), 'ping 处理器已注册')
  const result = await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  assert.deepEqual(result, { ok: true, rootPath: root })
})

test('TC-004 集成：repos.scan 处理器返回扫描结果与 revision', async () => {
  const root = await tmpRoot()
  await initRepo(join(root, 'repo-a'))
  const orca = fakeOrca(root)
  await activate(orca)
  const result = await orca.handlers.get('repos.scan')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  assert.equal(result.repos.length, 1)
  assert.equal(result.repos[0].name, 'repo-a')
  assert.match(result.revision, /^[0-9a-f]{40}$/)
})

test('TC-004 集成：workspace.created/removed 事件清缓存（下次请求重新解析）', async () => {
  const root = await tmpRoot()
  const orca = fakeOrca(root)
  await activate(orca)
  assert.ok(orca.eventHandlers.has('workspace.created'))
  assert.ok(orca.eventHandlers.has('workspace.removed'))
  // First resolution populates the cache
  await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  // After the event the cache is invalid and workspace.list runs again
  orca.eventHandlers.get('workspace.created')(undefined)
  const again = await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  assert.equal(again.rootPath, root)
})

test('异常：请求缺少 workspaceId 时抛错（不兜底）', async () => {
  const root = await tmpRoot()
  const orca = fakeOrca(root)
  await activate(orca)
  await assert.rejects(
    () => orca.handlers.get('ping')({}, { panel: { id: 'p' }, signal: undefined }),
    /workspaceId/
  )
})

/** Build a fake host with a real repository; returns {orca, repo}. */
async function fakeOrcaWithRepo() {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'repo'))
  return { orca: fakeOrca(repo), repo, root }
}

test('P3 集成：全部数据命令处理器已注册（branches.list/graph.load/commit.files/commit.diff/wip.status）', async () => {
  const { orca, repo } = await fakeOrcaWithRepo()
  await activate(orca)
  for (const name of ['branches.list', 'graph.load', 'commit.files', 'commit.diff', 'wip.status']) {
    assert.ok(orca.handlers.has(name), `${name} 处理器应已注册`)
  }
  // branches.list channel round trip (real repository)
  const ctx = { panel: { id: 'p' }, signal: undefined }
  const branches = await orca.handlers.get('branches.list')({ repoKey: repo }, ctx)
  assert.equal(branches.branches[0].name, 'main')
  assert.equal(branches.branches[0].isHead, true)
  // graph.load channel round trip
  const graph = await orca.handlers.get('graph.load')({ repoKey: repo }, ctx)
  assert.equal(graph.commits.length, 1)
  assert.match(graph.revision, /^[0-9a-f]{40}$/)
  // wip.status channel round trip
  const wip = await orca.handlers.get('wip.status')({ repoKey: repo }, ctx)
  assert.equal(wip.branchInfo.head, 'main')
})

test('P3 集成：repos.scan 后 watcher 建立，.git 变更经 orca.panels.post 推送 graph.changed', async () => {
  const { orca, repo } = await fakeOrcaWithRepo()
  await activate(orca)
  const ctx = { panel: { id: 'p' }, signal: undefined }
  // The first repos.scan triggers watcher setup
  const scan1 = await orca.handlers.get('repos.scan')({ workspaceId: 'ws-1' }, ctx)
  assert.equal(scan1.repos.length, 1)
  // Repo change → graph.changed push (carrying repoKey/revision; 400ms debounce + polling window)
  await writeFile(join(repo, 'chg.txt'), '变更\n')
  await git(repo, 'add', '.')
  await git(repo, 'commit', '-m', '触发推送')
  const start = Date.now()
  while (orca.posted.length === 0 && Date.now() - start < 4000) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.equal(orca.posted.length, 1, '应推送一次 graph.changed')
  assert.equal(orca.posted[0].event, 'graph.changed')
  assert.equal(orca.posted[0].payload.repoKey, scan1.repos[0].key)
  assert.ok(typeof orca.posted[0].payload.revision === 'string' && orca.posted[0].payload.revision.length > 0)
})
