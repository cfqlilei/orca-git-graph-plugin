// TC-004 / TC-006 (P4): the change region opens file diffs through the host's `editor.openDiff`.
// Target: worker/main.mjs `file.openDiff` handler and the ping capability probe.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import activate from '../worker/main.mjs'
import { createCannedGitHost } from './host-fixture.mjs'

/** A full commit sha (the worker forwards it; the host owns the strict format check). */
const SHA = 'a'.repeat(40)

/** The request context Orca passes to a panel handler. */
const ctx = { panel: { id: 'p' }, signal: undefined }

/**
 * Fake orca worker API: registers handlers and answers host calls from a canned host.
 * @param {{apiMinor?: number, hasGitHistory?: boolean, hasEditorOpenDiff?: boolean, editorFailure?: Error}} [options]
 */
function fakeOrca(options = {}) {
  const handlers = new Map()
  const answers = {
    'git.repoPage': {}, 'git.branchPage': {}, 'git.graphContext': {},
    'git.history': { commits: [], hasMore: false },
    'editor.openDiff': options.editorFailure ?? { opened: true }
  }
  const { host, calls } = createCannedGitHost(answers)
  const has = (method) => {
    if (method === 'git.history') {
      return options.hasGitHistory !== false
    }
    if (method === 'editor.openDiff') {
      return options.hasEditorOpenDiff !== false
    }
    return host.has(method)
  }
  const orca = {
    handlers,
    api: { major: 1, minor: options.apiMinor ?? 19 },
    panels: {
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    },
    events: {
      on() {
        return { dispose: () => undefined }
      }
    },
    host: { call: host.call, has },
    log: () => undefined
  }
  return { orca, calls }
}

/** Activate the worker over one fake host. */
async function activated(options = {}) {
  const fake = fakeOrca(options)
  await activate(fake.orca)
  return fake
}

test('TC-004-1 正常：提交行把 workspace/repo/path/sha 转发为 editor.openDiff 参数', async () => {
  const { orca, calls } = await activated()
  const handler = orca.handlers.get('file.openDiff')
  assert.equal(typeof handler, 'function', 'file.openDiff 处理器应已注册')
  const result = await handler({ workspaceId: 'ws-1', repoKey: '', sha: SHA, path: 'src/a.ts', staged: false }, ctx)
  assert.deepEqual(result, { opened: true })
  assert.deepEqual(calls, [
    {
      method: 'editor.openDiff',
      params: { workspaceId: 'ws-1', repo: '', path: 'src/a.ts', target: SHA }
    }
  ])
})

test('TC-004-1 正常：子仓库 repoKey 原样作为 repo 透传', async () => {
  const { orca, calls } = await activated()
  await orca.handlers.get('file.openDiff')({ workspaceId: 'ws-1', repoKey: 'pkg/sub', sha: SHA, path: 'a.ts' }, ctx)
  assert.deepEqual(calls[0].params, { workspaceId: 'ws-1', repo: 'pkg/sub', path: 'a.ts', target: SHA })
})

test('TC-004-2 边界：WIP 行转发 staged；false 或缺省都显式传 false', async () => {
  for (const [input, expected] of [
    [{ staged: true }, true],
    [{ staged: false }, false],
    [{}, false]
  ]) {
    const { orca, calls } = await activated()
    await orca.handlers.get('file.openDiff')({ workspaceId: 'ws-1', repoKey: '', sha: 'WIP', path: 'a.txt', ...input }, ctx)
    assert.deepEqual(calls[0].params, { workspaceId: 'ws-1', repo: '', path: 'a.txt', target: 'WIP', staged: expected })
  }
})

test('TC-004-3 异常：缺 workspaceId / repoKey / path / sha 抛错且不调用宿主', async () => {
  const cases = [
    [{}, /workspaceId/],
    [{ workspaceId: 'ws-1', sha: SHA, path: 'a.txt' }, /repoKey/],
    [{ workspaceId: 'ws-1', repoKey: '', sha: SHA }, /path/],
    [{ workspaceId: 'ws-1', repoKey: '', sha: '', path: 'a.txt' }, /sha/],
    [{ workspaceId: 'ws-1', repoKey: '', sha: SHA, path: '' }, /path/]
  ]
  for (const [input, pattern] of cases) {
    const { orca, calls } = await activated()
    await assert.rejects(() => orca.handlers.get('file.openDiff')(input, ctx), pattern)
    assert.deepEqual(calls, [], '参数非法时不得调用宿主')
  }
})

test('TC-004 异常：宿主错误原样抛给面板（不本地重试、不降级）', async () => {
  const failure = Object.assign(new Error('this workspace lives on an SSH host'), { code: 'unavailable' })
  const { orca, calls } = await activated({ editorFailure: failure })
  await assert.rejects(
    () => orca.handlers.get('file.openDiff')({ workspaceId: 'ws-1', repoKey: '', sha: SHA, path: 'a.txt' }, ctx),
    (error) => error === failure
  )
  assert.equal(calls.length, 1)
})

test('TC-006-1 正常：minor=19 且宿主具备 editor.openDiff 时 ping ok', async () => {
  const { orca } = await activated({ apiMinor: 19, hasGitHistory: true, hasEditorOpenDiff: true })
  assert.equal((await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx)).ok, true)
})

test('TC-006-2 边界：minor=12 时 ping false（面板进入升级空态）', async () => {
  const { orca } = await activated({ apiMinor: 12, hasGitHistory: true, hasEditorOpenDiff: true })
  assert.equal((await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx)).ok, false)
})

test('TC-006-3 异常：宿主缺 editor.openDiff 时 ping false', async () => {
  const { orca } = await activated({ apiMinor: 19, hasGitHistory: true, hasEditorOpenDiff: false })
  assert.equal((await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, ctx)).ok, false)
})
