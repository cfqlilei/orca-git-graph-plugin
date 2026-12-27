// TC-006: worker data-command surface over the host git methods (host fixture backed by a real
// temp repository). Targets: worker/main.mjs handlers + worker/host-project.mjs + worker/diff-slice.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import activate from '../worker/main.mjs'
import { createGitBackedHost } from './host-fixture.mjs'
import { tmpRoot, cleanup, git, initRepo, GIT_ENV } from './helpers.mjs'

const exec = promisify(execFile)

after(async () => {
  await cleanup()
})

/** Commit timestamp sequence: keeps git log ordering deterministic. */
let dateSeq = 0

/** Make one file commit in repo (timestamps increase, keeping log order deterministic). */
async function commitFile(repo, name, content, message, author = '测试作者') {
  await writeFile(join(repo, name), content)
  dateSeq += 1
  const date = `2026-11-01T10:${String(dateSeq).padStart(2, '0')}:00+08:00`
  const env = {
    ...process.env,
    ...GIT_ENV,
    GIT_AUTHOR_NAME: author,
    GIT_COMMITTER_NAME: author,
    GIT_AUTHOR_EMAIL: `${author}@example.com`,
    GIT_COMMITTER_EMAIL: `${author}@example.com`,
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date
  }
  await exec('git', ['add', name], { cwd: repo, env })
  await exec('git', ['commit', '-m', message, '--allow-empty'], { cwd: repo, env })
  return (await git(repo, 'rev-parse', 'HEAD')).trim()
}

/** Build a fork+merge fixture: main: c1 → c3 → M(merge feat); feat: c1 → c2 (commit timestamps increase, order deterministic). */
async function buildForkMerge() {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'fm'))
  dateSeq = 0
  const c1 = (await git(repo, 'rev-parse', 'HEAD')).trim()
  await git(repo, 'checkout', '-b', 'feat')
  const c2 = await commitFile(repo, 'b.txt', 'feat 行1\nfeat 行2\n', 'feat: 新增 b')
  await git(repo, 'checkout', 'main')
  const c3 = await commitFile(repo, 'a.txt', 'hello\nmain 行1\n', 'main: 修改 a', '主干部署')
  // Merge commit dated after both sides so log sorting puts the merge first
  dateSeq += 1
  const mergeDate = `2026-11-01T10:${String(dateSeq).padStart(2, '0')}:00+08:00`
  await exec('git', ['merge', '--no-ff', '-m', 'merge: 合并 feat', 'feat'], {
    cwd: repo,
    env: { ...process.env, ...GIT_ENV, GIT_AUTHOR_DATE: mergeDate, GIT_COMMITTER_DATE: mergeDate }
  })
  const merge = (await git(repo, 'rev-parse', 'HEAD')).trim()
  return { root, repo, shas: { c1, c2, c3, merge } }
}

/** Hide one host method from a fixture (an older Orca build without the staging surface). */
function withoutMethod(fixture, method) {
  return {
    calls: fixture.calls,
    host: {
      call: fixture.host.call,
      has: (name) => name !== method && fixture.host.has(name)
    }
  }
}

/** A fixture whose one host method rejects with `error` (everything else delegates). */
function failingMethod(fixture, method, error) {
  return {
    calls: fixture.calls,
    host: {
      async call(name, params) {
        if (name === method) {
          fixture.calls.push({ method: name, params })
          throw error
        }
        return fixture.host.call(name, params)
      },
      has: fixture.host.has
    }
  }
}

/** Activate the worker over one repository fixture and return its registered handlers. */
async function handlersFor(repo, fixture = createGitBackedHost(repo)) {
  const { host, calls } = fixture
  const handlers = new Map()
  await activate({
    api: { major: 1, minor: 12 },
    panels: {
      handle: (name, handler) => {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      },
      post: () => undefined
    },
    events: { on: () => ({ dispose: () => undefined }) },
    host,
    log: () => undefined
  })
  // Every panel request carries the workspaceId (the host git methods address a workspace, not a path)
  const call = (name, input) => handlers.get(name)({ workspaceId: 'ws-test', ...input }, { panel: { id: 'p' }, signal: undefined })
  return { call, hostCalls: calls }
}

test('TC-006-1 正常：分叉+合并的 graph.load 返回 parents/refs/作者/时间', async () => {
  const { repo, shas } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  const { commits, nextCursor, revision } = await call('graph.load', { repoKey: '', limit: 100, includeStatistics: true })
  assert.equal(commits.length, 4)
  assert.equal(nextCursor, null)
  assert.equal(revision, shas.merge)
  const mergeRow = commits.find((c) => c.sha === shas.merge)
  const c2Row = commits.find((c) => c.sha === shas.c2)
  const c1Row = commits.find((c) => c.sha === shas.c1)
  // Merge commit has two parents
  assert.deepEqual(mergeRow.parents.sort(), [shas.c3, shas.c2].sort())
  // Refs decoration: HEAD -> main and main points at the merge
  assert.ok(mergeRow.refs.includes('HEAD -> main'), `refs 应含 HEAD -> main：${mergeRow.refs}`)
  assert.ok(mergeRow.refs.includes('main'))
  // Root commit has no parents
  assert.deepEqual(c1Row.parents, [])
  // Field parsing
  assert.equal(c2Row.message, 'feat: 新增 b')
  assert.equal(c2Row.author, '测试作者')
  assert.match(c2Row.date, /^2026-11-01T\d{2}:\d{2}:\d{2}\+\d{2}:\d{2}$/)
  // Per-commit statistics ride along only when the caller asked for them (the panel asks only
  // while the changes column is visible); TC-005-4 covers the default
  assert.deepEqual(c2Row.statistics, { files: 1, insertions: 2, deletions: 0 })
})

test('TC-005-4 边界：未请求统计时 graph.load 每行 statistics 为 null（隐藏变更列不求 diff）', async () => {
  const { repo } = await buildForkMerge()
  const { call, hostCalls } = await handlersFor(repo)
  const { commits } = await call('graph.load', { repoKey: '', limit: 100 })
  assert.equal(commits.length, 4)
  for (const row of commits) {
    assert.equal(row.statistics, null, `未请求统计的行应留 null：${row.sha}`)
  }
  // The gate sits in the worker: the host history call carries no includeStatistics at all
  const history = hostCalls.filter((item) => item.method === 'git.history').at(-1)
  assert.equal('includeStatistics' in history.params, false)
})

test('TC-006-1 正常：commit.files 与宿主提交对比一致（合并提交）', async () => {
  const { repo, shas } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  const { files, summary } = await call('commit.files', { repoKey: '', sha: shas.merge })
  // The --no-ff merge brings b.txt to the main side: A with 2 lines
  const bRow = files.find((f) => f.path === 'b.txt')
  assert.equal(bRow.status, 'A')
  assert.equal(bRow.add, 2)
  assert.equal(bRow.del, 0)
  assert.equal(summary.add, 1)
  // c2 commit: one added file
  const c2Files = await call('commit.files', { repoKey: '', sha: shas.c2 })
  assert.equal(c2Files.files.length, 1)
  assert.deepEqual(c2Files.summary, { add: 1, mod: 0, del: 0 })
  // Root commit: the initial file shows up
  const c1Files = await call('commit.files', { repoKey: '', sha: shas.c1 })
  assert.equal(c1Files.files.length, 1)
  assert.equal(c1Files.files[0].path, 'a.txt')
})

test('TC-006-1 正常：wip.status 合并 staged/unstaged/untracked 并聚合文件计数', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'wip'))
  // Staged: modify a.txt then add; unstaged: modify again; untracked: a new file
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\n')
  await git(repo, 'add', 'a.txt')
  await writeFile(join(repo, 'a.txt'), 'hello\nunstaged\nsecond\n')
  await writeFile(join(repo, 'new.txt'), 'x\n')
  const { call } = await handlersFor(repo)
  const status = await call('wip.status', { repoKey: '' })
  assert.deepEqual(Object.keys(status).sort(), ['files', 'lineStats', 'summary'], 'wip.status 不再返回 branchInfo')
  const { files, summary } = status
  const aRow = files.find((f) => f.path === 'a.txt')
  assert.equal(aRow.staged, 'M')
  assert.equal(aRow.unstaged, 'M')
  const newRow = files.find((f) => f.path === 'new.txt')
  assert.equal(newRow.untracked, true)
  assert.equal(files.length, 2)
  // Aggregation rule: a.txt M on both sides counts once as modified; untracked new.txt counts as added
  assert.equal(summary.add, 1)
  assert.equal(summary.mod, 1)
  assert.equal(summary.del, 0)
  assert.deepEqual(aRow.stats, { staged: { add: 1, del: 0 }, unstaged: { add: 2, del: 1 } })
  assert.equal(newRow.stats, undefined)
  assert.deepEqual(status.lineStats, { insertions: 3, deletions: 1 })
})

test('TC-006-1 正常：branches.list 返回分支，图页返回标签装饰，分支项含 pushed 与 worktree', async () => {
  const root = await tmpRoot()
  // origin baseline + clone one ahead and one behind
  const origin = await initRepo(join(root, 'origin'))
  const clone = join(root, 'clone')
  await exec('git', ['clone', origin, clone], { cwd: root, env: { ...process.env, ...GIT_ENV } })
  await commitFile(origin, 'o.txt', 'o\n', 'origin: 落后提交')
  await commitFile(clone, 'c.txt', 'c\n', 'clone: 领先提交')
  // Refresh the remote-tracking ref so ahead/behind counts the new origin commit (fixture preparation)
  await exec('git', ['fetch', 'origin'], { cwd: clone, env: { ...process.env, ...GIT_ENV } })
  await git(clone, 'tag', 'v1.0.0')
  const { call } = await handlersFor(clone)
  const { branches } = await call('branches.list', { repoKey: '', offset: 0, limit: 10, query: '' })
  const mainBranch = branches.find((b) => b.name === 'main')
  assert.ok(mainBranch, '应含 main 分支')
  assert.deepEqual(Object.keys(mainBranch).sort(), ['isHead', 'name', 'pushed', 'sha', 'worktree'])
  assert.equal(mainBranch.isHead, true)
  assert.equal(mainBranch.pushed, false, 'clone 领先 origin/main 一个提交，尖端不一致即未推送')
  assert.equal(mainBranch.worktree, true, '当前工作区检出了该分支')
  const { commits } = await call('graph.load', { repoKey: '' })
  assert.ok(commits.find(row => row.sha === mainBranch.sha).refs.includes('tag: v1.0.0'))
})

test('TC-006-2 边界：空仓（零提交）graph.load 返回空页不报错', async () => {
  const root = await tmpRoot()
  const dir = join(root, 'empty')
  await mkdir(dir)
  await git(dir, 'init', '-b', 'main')
  const { call } = await handlersFor(dir)
  const { commits, nextCursor, revision } = await call('graph.load', { repoKey: '' })
  assert.deepEqual(commits, [])
  assert.equal(nextCursor, null)
  assert.equal(revision, null)
})

test('TC-006-2 边界：单提交 + 二进制文件（行统计为 null）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'bin'))
  // Write a binary diff starting with the PNG magic bytes
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3])
  await writeFile(join(repo, 'img.png'), png)
  await git(repo, 'add', '.')
  await git(repo, 'commit', '-m', '加入二进制')
  const { call } = await handlersFor(repo)
  const { commits } = await call('graph.load', { repoKey: '' })
  assert.equal(commits.length, 2)
  // commit.files: binary add/del are null
  const { files } = await call('commit.files', { repoKey: '', sha: commits[0].sha })
  assert.equal(files[0].add, null)
  assert.equal(files[0].del, null)
})

test('TC-006-3 异常：坏 SHA 报错（宿主拒绝，不兜底）', async () => {
  const { repo } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  const bad = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef'
  await assert.rejects(() => call('commit.files', { repoKey: '', sha: bad }))
})

test('TC-004 未合并分支与主线共同显示且保持拓扑顺序', async () => {
  const { repo, shas } = await buildForkMerge()
  await git(repo, 'checkout', '-b', 'isolated', shas.c1)
  const isolated = await commitFile(repo, 'isolated.txt', 'new', 'isolated')
  await git(repo, 'checkout', 'main')
  const { call } = await handlersFor(repo)
  const page = await call('graph.load', { repoKey: '', limit: 100 })
  const order = page.commits.map(commit => commit.sha)
  assert.deepEqual(order, (await git(repo, 'log', '--topo-order', '--all', '--format=%H')).trim().split('\n'))
  assert.ok(order.includes(isolated) && order.includes(shas.merge))
  assert.equal((await git(repo, 'rev-parse', 'HEAD')).trim(), shas.merge)
})

test('正常：搜索 message/author 字段组合、大小写开关', async () => {
  const { repo, shas } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  // Match by message
  const byMsg = await call('graph.load', { repoKey: '', limit: 100, search: { text: '新增' } })
  assert.equal(byMsg.commits.length, 1)
  assert.equal(byMsg.commits[0].message, 'feat: 新增 b')
  // Match by author
  const byAuthor = await call('graph.load', { repoKey: '', limit: 100, search: { text: '主干部署', fields: ['author'] } })
  assert.equal(byAuthor.commits.length, 1)
  assert.equal(byAuthor.commits[0].sha, shas.c3)
  // Combined: the same text must match both fields (AND semantics) — the text is no author name, 0 hits
  const both = await call('graph.load', { repoKey: '', limit: 100, search: { text: '新增', fields: ['message', 'author'] } })
  assert.equal(both.commits.length, 0)
  // Case-insensitive toggle: 'FEAT' matches both fixture messages containing feat
  const ci = await call('graph.load', { repoKey: '', limit: 100, search: { text: 'FEAT', caseSensitive: false } })
  assert.equal(ci.commits.length, 2)
  const cs = await call('graph.load', { repoKey: '', limit: 100, search: { text: 'FEAT', caseSensitive: true } })
  assert.equal(cs.commits.length, 0)
})

test('正常：cursor 分页（limit 2 → 下一页续取）', async () => {
  const { repo, shas } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  const page1 = await call('graph.load', { repoKey: '', limit: 2 })
  assert.equal(page1.commits.length, 2)
  assert.equal(page1.commits[0].sha, shas.merge)
  assert.equal(typeof page1.nextCursor, 'number')
  const page2 = await call('graph.load', { repoKey: '', limit: 2, cursor: page1.nextCursor })
  assert.equal(page2.commits.length, 2)
  assert.equal(page2.nextCursor, null)
  // The two pages join without overlap
  const all = [...page1.commits, ...page2.commits].map((c) => c.sha)
  assert.equal(new Set(all).size, 4)
  assert.deepEqual(all, (await git(repo, 'log', '--topo-order', '--all', '--format=%H')).trim().split('\n'))
})

test('正常：WIP 文件列表（sha="WIP" 走工作区）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'wipd'))
  await writeFile(join(repo, 'a.txt'), 'hello\n新增行\n')
  const { call } = await handlersFor(repo)
  const { files, summary } = await call('commit.files', { repoKey: '', sha: 'WIP' })
  assert.equal(files.length, 1)
  assert.equal(files[0].path, 'a.txt')
  assert.equal(files[0].add, 1)
  assert.equal(files[0].del, 0)
  assert.deepEqual(summary, { add: 0, mod: 1, del: 0 })
})

// ---- DP-20261208-01 (REQ-002 / REQ-005 / REQ-009): file staging commands over the host git surface ----

test('TC-004-1 正常：files.stage 暂存指定路径后状态移入 staged 区', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'stage'))
  await writeFile(join(repo, 'a.txt'), 'hello\nchanged\n')
  await writeFile(join(repo, 'new.txt'), 'new\n')
  const { call, hostCalls } = await handlersFor(repo)
  const staged = await call('files.stage', { repoKey: '', paths: ['a.txt', 'new.txt'] })
  assert.deepEqual(staged, { ok: true })
  assert.deepEqual(hostCalls.at(-1), {
    method: 'git.stage',
    params: { workspaceId: 'ws-test', repo: '', paths: ['a.txt', 'new.txt'] }
  })
  const status = await call('wip.status', { repoKey: '' })
  const aRow = status.files.find((file) => file.path === 'a.txt')
  assert.equal(aRow.staged, 'M')
  assert.equal(aRow.unstaged, null)
  const newRow = status.files.find((file) => file.path === 'new.txt')
  assert.equal(newRow.staged, 'A')
  assert.equal(newRow.untracked, false, '暂存后的新文件不再是未跟踪条目')
})

test('TC-004-2 边界：files.unstage 取消暂存后回到 unstaged 区；repoKey 透传到嵌套仓库', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'unstage'))
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\n')
  await git(repo, 'add', 'a.txt')
  const { call, hostCalls } = await handlersFor(repo)
  const unstaged = await call('files.unstage', { repoKey: '', paths: ['a.txt'] })
  assert.deepEqual(unstaged, { ok: true })
  assert.deepEqual(hostCalls.at(-1), {
    method: 'git.unstage',
    params: { workspaceId: 'ws-test', repo: '', paths: ['a.txt'] }
  })
  const status = await call('wip.status', { repoKey: '' })
  assert.equal(status.files[0].staged, null)
  assert.equal(status.files[0].unstaged, 'M')

  // Nested repository: the repo key passes through (no root-only restriction), so the write lands
  // in the nested repository's index.
  const sub = await initRepo(join(root, 'sub'))
  await writeFile(join(sub, 'a.txt'), 'hello\nsub\n')
  const nested = await handlersFor(root)
  await nested.call('files.stage', { repoKey: 'sub', paths: ['a.txt'] })
  assert.deepEqual(nested.hostCalls.at(-1), {
    method: 'git.stage',
    params: { workspaceId: 'ws-test', repo: 'sub', paths: ['a.txt'] }
  })
  assert.equal((await git(sub, 'diff', '--cached', '--name-only')).trim(), 'a.txt', '写入落在子仓索引')
})

test('TC-004-3 异常：空 paths、非字符串路径、超限与宿主缺 git.stage 均拒绝且不调用宿主', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'stage-err'))
  const { call, hostCalls } = await handlersFor(repo)
  await assert.rejects(() => call('files.stage', { repoKey: '', paths: [] }), /paths/)
  await assert.rejects(() => call('files.stage', { repoKey: '', paths: 'a.txt' }), /paths/)
  await assert.rejects(() => call('files.stage', { repoKey: '', paths: ['a.txt', 1] }), /path/)
  await assert.rejects(
    () => call('files.stage', { repoKey: '', paths: Array.from({ length: 2001 }, (_, i) => `f${i}.txt`) }),
    /paths/
  )
  assert.deepEqual(hostCalls, [], '参数被拒时不调用宿主')

  // An older host without the staging surface: the refusal happens before any host call.
  const old = withoutMethod(createGitBackedHost(repo), 'git.stage')
  const oldHandlers = await handlersFor(repo, old)
  await assert.rejects(() => oldHandlers.call('files.stage', { repoKey: '', paths: ['a.txt'] }), /staging/)
  assert.deepEqual(oldHandlers.hostCalls, [])
})

test('TC-005-1 正常：files.discard 已跟踪文件恢复为索引内容', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'discard'))
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\n')
  await git(repo, 'add', 'a.txt')
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\nunstaged\n')
  const { call, hostCalls } = await handlersFor(repo)
  const discarded = await call('files.discard', { repoKey: '', paths: ['a.txt'] })
  assert.deepEqual(discarded, { ok: true })
  assert.deepEqual(hostCalls.at(-1), {
    method: 'git.discard',
    params: { workspaceId: 'ws-test', repo: '', paths: ['a.txt'] }
  })
  assert.equal(await readFile(join(repo, 'a.txt'), 'utf8'), 'hello\nstaged\n', '工作区内容回到索引内容')
  const status = await call('wip.status', { repoKey: '' })
  assert.equal(status.files[0].staged, 'M')
  assert.equal(status.files[0].unstaged, null)
})

test('TC-005-2 边界：files.discard 未跟踪文件被删除', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'discard-new'))
  await writeFile(join(repo, 'new.txt'), 'x\n')
  const { call } = await handlersFor(repo)
  await call('files.discard', { repoKey: '', paths: ['new.txt'] })
  await assert.rejects(() => readFile(join(repo, 'new.txt'), 'utf8'), { code: 'ENOENT' })
  const status = await call('wip.status', { repoKey: '' })
  assert.deepEqual(status.files, [])
})

test('TC-005-3 异常：宿主拒绝时错误透传（不吞错、不重试）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'discard-err'))
  const refusal = Object.assign(new Error('discard refused by the host'), { code: 'action_failed' })
  const fixture = failingMethod(createGitBackedHost(repo), 'git.discard', refusal)
  const { call, hostCalls } = await handlersFor(repo, fixture)
  await assert.rejects(
    () => call('files.discard', { repoKey: '', paths: ['a.txt'] }),
    (error) => error === refusal
  )
  assert.equal(hostCalls.filter((item) => item.method === 'git.discard').length, 1, '宿主只被调用一次')
})

test('TC-006-1 正常：合并冲突条目经 wip.status 投影为 conflicted=true', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'conflict'))
  await git(repo, 'checkout', '-b', 'other')
  await writeFile(join(repo, 'a.txt'), 'other\n')
  await git(repo, 'commit', '-am', 'other 改动')
  await git(repo, 'checkout', 'main')
  await writeFile(join(repo, 'a.txt'), 'main\n')
  await git(repo, 'commit', '-am', 'main 改动')
  // The merge stops on a conflict (fixture preparation): the status below is the unmerged state.
  await exec('git', ['merge', 'other'], { cwd: repo, env: { ...process.env, ...GIT_ENV } }).catch(() => undefined)
  const { call } = await handlersFor(repo)
  const status = await call('wip.status', { repoKey: '' })
  const conflictedRow = status.files.find((file) => file.path === 'a.txt')
  assert.equal(conflictedRow.conflicted, true)
  assert.equal(conflictedRow.untracked, false)
})

test('TC-006-2 边界：普通条目 conflicted=false', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'plain'))
  await writeFile(join(repo, 'a.txt'), 'hello\nchanged\n')
  const { call } = await handlersFor(repo)
  const status = await call('wip.status', { repoKey: '' })
  assert.equal(status.files[0].conflicted, false)
})
