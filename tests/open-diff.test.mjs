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

test('AC-005 Bot 仅用作用域目标读取历史、暂存和未暂存差异', async () => {
  const workspaceId = 'bot-git:scope'
  for (const side of [{sha: SHA}, {sha: 'WIP', staged: true}, {sha: 'WIP', staged: false}]) {
    const { orca } = await activated()
    const fake = createCannedGitHost({
      'editor.openDiff': new Error('This window does not list'),
      'git.diff': {kind:'text', originalContent:'same\nold\n', modifiedContent:'same\nnew\n'}
    })
    orca.host.call = fake.host.call
    const result = await orca.handlers.get('file.openDiff')({workspaceId,repoKey:'sub',path:'a',...side}, ctx)
    assert.deepEqual(fake.calls, [{method:'git.diff',params:{workspaceId,repo:'sub',path:'a',target:side.sha,
      ...(side.sha === 'WIP' ? {staged: side.staged} : {})}}])
    assert.match(result.patch, /-old\n\+new/)
    assert.equal(result.truncated, false)
  }
})

test('AC-005 Bot 二进制、空差异、增删、大文件和宿主拒绝', async () => {
  const { orca } = await activated()
  const read = (originalContent, modifiedContent, kind = 'text') => {
    orca.host.call = createCannedGitHost({'git.diff': {kind, originalContent, modifiedContent}}).host.call
    return orca.handlers.get('file.openDiff')({workspaceId:'bot-git:scope',repoKey:'',path:'a',sha:SHA},ctx)
  }
  assert.deepEqual(await read('', '', 'binary'), {kind:'binary'})
  assert.equal((await read('x','x')).patch, '')
  assert.match((await read('', 'x\n')).patch, /\+x/)
  assert.match((await read('x\n','')).patch, /-x/)
  const prefix = 'a\n'.repeat(50000)
  assert.match((await read(prefix, prefix+'y\n')).patch, /\+y/)
  for (const char of ['x', 'é', '中', '𠮷']) {
    const content = char.repeat(Math.floor(950000 / Buffer.byteLength(char)))
    const full = await read('', content)
    assert.equal(full.truncated, false)
    assert.ok(full.patch.includes(content))
    const result = await read('', content + content)
    assert.ok(result.truncated)
    assert.ok(result.patch.isWellFormed())
    assert.ok(Buffer.byteLength(result.patch) > 1047000)
    assert.ok(Buffer.byteLength(JSON.stringify(result)) < 1024 * 1024)
  }
  orca.host.call = createCannedGitHost({'git.diff':new Error('unbound')}).host.call
  await assert.rejects(orca.handlers.get('file.openDiff')({workspaceId:'bot-git:scope',repoKey:'',path:'a',sha:SHA},ctx), /unbound/)
})

test('AC-005 同一路径两侧都有改动时，未暂存仅显示索引到工作区', async () => {
  const { orca } = await activated()
  const fake = createCannedGitHost({'git.diff': ({staged}) => ({
    kind:'text', originalContent:'head\n', modifiedContent: staged ? 'index\n' : 'work\n'
  })})
  orca.host.call = fake.host.call
  const result = await orca.handlers.get('file.openDiff')({
    workspaceId:'bot-git:scope', repoKey:'', path:'both', sha:'WIP', staged:false, hasStaged:true
  },ctx)
  assert.match(result.patch, /-index\n\+work/)
  assert.doesNotMatch(result.patch, /head/)
})

test('AC-005 Bot 能力探测只依赖 git.diff，不依赖编辑器', async () => {
  const { orca } = await activated({ hasEditorOpenDiff: false })
  const ping = () => orca.handlers.get('ping')({ workspaceId: 'bot-git:scope' }, ctx)
  assert.equal((await ping()).ok, false)
  const has = orca.host.has
  orca.host.has = method => method === 'git.diff' || has(method)
  assert.equal((await ping()).ok, true)
})
