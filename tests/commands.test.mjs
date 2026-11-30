// TC-006: worker data-command surface over the host git methods (host fixture backed by a real
// temp repository). Targets: worker/main.mjs handlers + worker/host-project.mjs + worker/diff-slice.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { realpath } from 'node:fs/promises'
import { writeFile, mkdir } from 'node:fs/promises'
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

/** Activate the worker over one repository fixture and return its registered handlers. */
async function handlersFor(repo) {
  const { host, calls } = createGitBackedHost(repo)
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

test('TC-006-1 正常：commit.diff hunk 与 git show 输出等价', async () => {
  const { repo, shas } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  // c3 modifies a.txt: hello → hello+main line 1, one hunk
  const sliced = await call('commit.diff', { repoKey: '', sha: shas.c3, path: 'a.txt' })
  assert.equal(sliced.hunks.length, 1)
  assert.match(sliced.hunks[0].header, /^@@ -1 \+1,2 @@/)
  assert.ok(sliced.hunks[0].lines.some((l) => l.startsWith('+') && l.includes('main 行1')))
  assert.equal(sliced.hasMore, false)
  assert.equal(sliced.cursor, null)
  assert.equal(sliced.truncated, false)
  // Equivalent to raw git show output: joined hunk lines = the show hunk section
  const raw = await git(repo, 'show', '--format=', '--unified=3', shas.c3, '--', 'a.txt')
  const rawLines = raw.split('\n')
  const hunkStart = rawLines.findIndex((l) => l.startsWith('@@'))
  const rawHunk = rawLines.slice(hunkStart).join('\n').replace(/\n$/, '')
  const rebuilt = [sliced.hunks[0].header, ...sliced.hunks[0].lines].join('\n')
  assert.equal(rebuilt, rawHunk)
})

test('TC-006-1 正常：wip.status 合并 staged/unstaged/untracked 与 upstream 计数', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'wip'))
  // Staged: modify a.txt then add; unstaged: modify again; untracked: a new file
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\n')
  await git(repo, 'add', 'a.txt')
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\nunstaged\n')
  await writeFile(join(repo, 'new.txt'), 'x\n')
  const { call } = await handlersFor(repo)
  const { files, summary, branchInfo } = await call('wip.status', { repoKey: '' })
  assert.equal(branchInfo.head, 'main')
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
  // No upstream: ahead/behind null
  assert.equal(branchInfo.ahead, null)
  assert.equal(branchInfo.behind, null)
})

test('TC-006-1 正常：branches.list 返回分支/tag 与 ahead/behind', async () => {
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
  const { branches, tags } = await call('branches.list', { repoKey: '' })
  const mainBranch = branches.find((b) => b.name === 'main')
  assert.ok(mainBranch, '应含 main 分支')
  assert.equal(mainBranch.isHead, true)
  assert.equal(mainBranch.ahead, 1)
  assert.equal(mainBranch.behind, 1)
  assert.equal(tags.length, 1)
  assert.equal(tags[0].name, 'v1.0.0')
  assert.match(tags[0].sha, /^[0-9a-f]{40}$/)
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
  // commit.diff: binary content yields no hunks
  const diff = await call('commit.diff', { repoKey: '', sha: commits[0].sha, path: 'img.png' })
  assert.deepEqual(diff.hunks, [])
})

test('TC-006-3 异常：坏 SHA 报错（宿主拒绝，不兜底）', async () => {
  const { repo } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  const bad = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef'
  await assert.rejects(() => call('commit.files', { repoKey: '', sha: bad }))
})

test('正常：refs 限定（all / current / 指定分支）', async () => {
  const { repo, shas } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  // refs 'feat': newest is c2
  const featPage = await call('graph.load', { repoKey: '', refs: 'feat', limit: 100 })
  assert.equal(featPage.commits[0].sha, shas.c2)
  assert.equal(featPage.commits.length, 2)
  // current (HEAD=main): newest is the merge
  const curPage = await call('graph.load', { repoKey: '', refs: 'current', limit: 100 })
  assert.equal(curPage.commits[0].sha, shas.merge)
  assert.equal(curPage.commits.length, 4)
  // all (default): every ref
  const allPage = await call('graph.load', { repoKey: '', limit: 100 })
  assert.equal(allPage.commits.length, 4)
})

test('正常：搜索 message/author 字段组合、大小写开关', async () => {
  const { repo } = await buildForkMerge()
  const { call } = await handlersFor(repo)
  // Match by message
  const byMsg = await call('graph.load', { repoKey: '', limit: 100, search: { text: '新增' } })
  assert.equal(byMsg.commits.length, 1)
  assert.equal(byMsg.commits[0].message, 'feat: 新增 b')
  // Match by author
  const byAuthor = await call('graph.load', { repoKey: '', limit: 100, search: { text: '主干部署', fields: ['author'] } })
  assert.equal(byAuthor.commits.length, 1)
  assert.equal(byAuthor.commits[0].sha, (await call('graph.load', { repoKey: '', refs: 'current', limit: 100 })).commits[1].sha)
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
  assert.equal(page2.commits[0].sha, shas.c2)
  assert.equal(page2.nextCursor, null)
  // The two pages join without overlap
  const all = [...page1.commits, ...page2.commits].map((c) => c.sha)
  assert.equal(new Set(all).size, 4)
})

test('正常：WIP 文件列表与 diff（sha="WIP" 走工作区）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'wipd'))
  await writeFile(join(repo, 'a.txt'), 'hello\n新增行\n')
  const { call } = await handlersFor(repo)
  const { files, summary } = await call('commit.files', { repoKey: '', sha: 'WIP' })
  assert.equal(files.length, 1)
  assert.equal(files[0].path, 'a.txt')
  // The working-tree status carries no line stats: the row keeps null instead of a faked count
  assert.equal(files[0].add, null)
  assert.deepEqual(summary, { add: 0, mod: 1, del: 0 })
  const diff = await call('commit.diff', { repoKey: '', sha: 'WIP', path: 'a.txt' })
  assert.equal(diff.hunks.length, 1)
  assert.ok(diff.hunks[0].lines.some((l) => l.startsWith('+新增行')))
})

// ---- TC-007 (revamp plan): branch → worktree mapping (REQ-009, host git.refs worktreePath) ----

test('TC-007-1 正常：链接工作树检出分支映射工作树根路径，主工作树分支同样映射', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'main-repo'))
  // Linked worktree on a new branch: git worktree add <dir> -b <branch>
  const wtDir = join(root, 'wt-linked')
  await exec('git', ['worktree', 'add', '-b', 'feature/x', wtDir], { cwd: repo, env: { ...process.env, ...GIT_ENV } })
  // git normalizes worktree paths it writes (macOS /var → /private/var): compare real paths
  const realRepo = await realpath(repo)
  const realWt = await realpath(wtDir)
  const { call } = await handlersFor(repo)
  const { branches } = await call('branches.list', { repoKey: '' })
  const mainRow = branches.find((b) => b.name === 'main')
  const featRow = branches.find((b) => b.name === 'feature/x')
  assert.ok(mainRow, '应含 main')
  assert.ok(featRow, '应含 feature/x')
  // Main worktree: HEAD branch maps to the repository root
  assert.equal(mainRow.worktree, realRepo)
  // Linked worktree: maps to its own root path
  assert.equal(featRow.worktree, realWt)
})

test('TC-007-2 边界：未被检出的分支 worktree 为 null', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'plain'))
  await git(repo, 'branch', 'unused')
  const { call } = await handlersFor(repo)
  const { branches } = await call('branches.list', { repoKey: '' })
  const mainRow = branches.find((b) => b.name === 'main')
  const unusedRow = branches.find((b) => b.name === 'unused')
  assert.equal(mainRow.worktree, await realpath(repo), '主工作树检出分支应映射（realpath 规范形态）')
  assert.equal(unusedRow.worktree, null, '未被检出的分支应为 null')
})

test('TC-007-2 边界：无 upstream 分支的 ahead/behind 为 null 不报错', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'noup'))
  const { call } = await handlersFor(repo)
  const { branches } = await call('branches.list', { repoKey: '' })
  assert.ok(branches.length > 0)
  for (const row of branches) {
    assert.equal(row.ahead, null)
    assert.equal(row.behind, null)
  }
})
