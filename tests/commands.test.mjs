// TC-006：worker 数据命令面输出正确性（真实临时 git 仓 fixture）。
// 被测对象：worker/graph-page.mjs（loadGraph/listBranches）、worker/change-list.mjs（listCommitFiles/loadWipStatus）、worker/diff-slice.mjs（sliceCommitDiff）
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile, mkdir } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { loadGraph, listBranches } from '../worker/graph-page.mjs'
import { listCommitFiles, loadWipStatus } from '../worker/change-list.mjs'
import { sliceCommitDiff } from '../worker/diff-slice.mjs'
import { tmpRoot, cleanup, git, initRepo, GIT_ENV } from './helpers.mjs'

const exec = promisify(execFile)

after(async () => {
  await cleanup()
})

/** 提交时间序号：保证 git log 按时间排序确定性。 */
let dateSeq = 0

/** 在 repo 内做一次文件提交（时间递增，保证 log 顺序确定）。 */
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

/** 构建分叉+合并夹具：main: c1 → c3 → M(merge feat)；feat: c1 → c2（提交时间递增，顺序确定）。 */
async function buildForkMerge() {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'fm'))
  dateSeq = 0
  const c1 = (await git(repo, 'rev-parse', 'HEAD')).trim()
  await git(repo, 'checkout', '-b', 'feat')
  const c2 = await commitFile(repo, 'b.txt', 'feat 行1\nfeat 行2\n', 'feat: 新增 b')
  await git(repo, 'checkout', 'main')
  const c3 = await commitFile(repo, 'a.txt', 'hello\nmain 行1\n', 'main: 修改 a', '主干部署')
  // 合并提交时间晚于两侧，保证 log 排序 merge 在首
  dateSeq += 1
  const mergeDate = `2026-11-01T10:${String(dateSeq).padStart(2, '0')}:00+08:00`
  await exec('git', ['merge', '--no-ff', '-m', 'merge: 合并 feat', 'feat'], {
    cwd: repo,
    env: { ...process.env, ...GIT_ENV, GIT_AUTHOR_DATE: mergeDate, GIT_COMMITTER_DATE: mergeDate }
  })
  const merge = (await git(repo, 'rev-parse', 'HEAD')).trim()
  return { root, repo, shas: { c1, c2, c3, merge } }
}

test('TC-006-1 正常：分叉+合并的 graph.load 返回 parents/refs/统计正确', async () => {
  const { repo, shas } = await buildForkMerge()
  const { commits, nextCursor, revision } = await loadGraph(repo, {})
  assert.equal(commits.length, 4)
  assert.equal(nextCursor, null)
  assert.equal(revision, shas.merge)
  const mergeRow = commits.find((c) => c.sha === shas.merge)
  const c2Row = commits.find((c) => c.sha === shas.c2)
  const c1Row = commits.find((c) => c.sha === shas.c1)
  // 合并提交双父
  assert.deepEqual(mergeRow.parents.sort(), [shas.c3, shas.c2].sort())
  // refs 装饰：HEAD -> main 与 main 指向 merge
  assert.ok(mergeRow.refs.some((r) => r.includes('HEAD -> main')), `refs 应含 HEAD -> main：${mergeRow.refs}`)
  assert.ok(mergeRow.refs.some((r) => r === 'main'))
  // 根提交无父
  assert.deepEqual(c1Row.parents, [])
  // 字段解析
  assert.equal(c2Row.message, 'feat: 新增 b')
  assert.equal(c2Row.author, '测试作者')
  assert.equal(c2Row.email, '测试作者@example.com')
  assert.match(c2Row.date, /^2026-11-01T\d{2}:\d{2}:\d{2}\+\d{2}:\d{2}$/)
  // 统计：c2 新增文件 2 行
  assert.equal(c2Row.files, 1)
  assert.equal(c2Row.add, 2)
  assert.equal(c2Row.mod, 0)
  assert.equal(c2Row.del, 0)
  void c1Row
})

test('TC-006-1 正常：commit.files 与 numstat 聚合一致（合并提交）', async () => {
  const { repo, shas } = await buildForkMerge()
  const { files, summary } = await listCommitFiles(repo, shas.merge)
  // merge（--no-ff）对 main 侧带入 b.txt：A 2 行
  const bRow = files.find((f) => f.path === 'b.txt')
  assert.equal(bRow.status, 'A')
  assert.equal(bRow.add, 2)
  assert.equal(bRow.del, 0)
  assert.equal(summary.add, 1)
  // c2 提交：单文件 A
  const c2Files = await listCommitFiles(repo, shas.c2)
  assert.equal(c2Files.files.length, 1)
  assert.deepEqual(c2Files.summary, { add: 1, mod: 0, del: 0 })
  // 根提交：diff-tree --root 可见初始文件
  const c1Files = await listCommitFiles(repo, shas.c1)
  assert.equal(c1Files.files.length, 1)
  assert.equal(c1Files.files[0].path, 'a.txt')
})

test('TC-006-1 正常：commit.diff hunk 与 git show 输出等价', async () => {
  const { repo, shas } = await buildForkMerge()
  // c3 修改 a.txt：hello → hello+main 行1，单 hunk
  const sliced = await sliceCommitDiff(repo, shas.c3, 'a.txt')
  assert.equal(sliced.hunks.length, 1)
  assert.match(sliced.hunks[0].header, /^@@ -1 \+1,2 @@/)
  assert.ok(sliced.hunks[0].lines.some((l) => l.startsWith('+') && l.includes('main 行1')))
  assert.equal(sliced.hasMore, false)
  assert.equal(sliced.cursor, null)
  assert.equal(sliced.truncated, false)
  // 与 git show 原始输出等价：hunk 行拼接 = show 的 hunk 部分
  const raw = await git(repo, 'show', '--format=', '--unified=3', shas.c3, '--', 'a.txt')
  const rawLines = raw.split('\n')
  const hunkStart = rawLines.findIndex((l) => l.startsWith('@@'))
  const rawHunk = rawLines.slice(hunkStart).filter((l) => l !== '' || true).join('\n').replace(/\n$/, '')
  const rebuilt = [sliced.hunks[0].header, ...sliced.hunks[0].lines].join('\n')
  assert.equal(rebuilt, rawHunk)
})

test('TC-006-1 正常：wip.status 解析 porcelain v2（staged/unstaged/untracked/branch.ab）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'wip'))
  // staged：修改 a.txt 后 add；unstaged：再改一次；untracked：新文件
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\n')
  await git(repo, 'add', 'a.txt')
  await writeFile(join(repo, 'a.txt'), 'hello\nstaged\nunstaged\n')
  await writeFile(join(repo, 'new.txt'), 'x\n')
  const { files, summary, branchInfo } = await loadWipStatus(repo)
  assert.equal(branchInfo.head, 'main')
  const aRow = files.find((f) => f.path === 'a.txt')
  assert.equal(aRow.staged, 'M')
  assert.equal(aRow.unstaged, 'M')
  const newRow = files.find((f) => f.path === 'new.txt')
  assert.equal(newRow.untracked, true)
  assert.equal(files.length, 2)
  // 聚合口径：a.txt 双侧 M 计修改，new.txt 未跟踪计新增
  assert.equal(summary.add, 1)
  assert.equal(summary.mod, 1)
  assert.equal(summary.del, 0)
  // 无上游：ahead/behind null
  assert.equal(branchInfo.ahead, null)
  assert.equal(branchInfo.behind, null)
})

test('TC-006-1 正常：branches.list 返回分支/tag 与 ahead/behind', async () => {
  const root = await tmpRoot()
  // origin 基线 + clone 领先落后各 1
  const origin = await initRepo(join(root, 'origin'))
  const clone = join(root, 'clone')
  await exec('git', ['clone', origin, clone], { cwd: root, env: { ...process.env, ...GIT_ENV } })
  await commitFile(origin, 'o.txt', 'o\n', 'origin: 落后提交')
  await commitFile(clone, 'c.txt', 'c\n', 'clone: 领先提交')
  // 刷新远端跟踪引用，使 ahead/behind 计入 origin 侧新提交（夹具准备动作）
  await exec('git', ['fetch', 'origin'], { cwd: clone, env: { ...process.env, ...GIT_ENV } })
  await git(clone, 'tag', 'v1.0.0')
  const { branches, tags } = await listBranches(clone)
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
  const { commits, nextCursor, revision } = await loadGraph(dir, {})
  assert.deepEqual(commits, [])
  assert.equal(nextCursor, null)
  assert.equal(revision, null)
})

test('TC-006-2 边界：单提交 + 二进制文件（numstat 为 -）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'bin'))
  // PNG 魔数开头写入二进制差异
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3])
  await writeFile(join(repo, 'img.png'), png)
  await git(repo, 'add', '.')
  await git(repo, 'commit', '-m', '加入二进制')
  const { commits } = await loadGraph(repo, {})
  assert.equal(commits.length, 2)
  const binRow = commits[0]
  assert.equal(binRow.files, 1)
  assert.equal(binRow.add, 0)
  assert.equal(binRow.del, 0)
  // commit.files：二进制 add/del 为 null
  const { files } = await listCommitFiles(repo, binRow.sha)
  assert.equal(files[0].add, null)
  assert.equal(files[0].del, null)
})

test('TC-006-3 异常：坏 SHA 返回错误（action_failed 带 stderr 摘要）', async () => {
  const { repo } = await buildForkMerge()
  const bad = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef'
  await assert.rejects(() => loadGraph(repo, { refs: bad }), /bad object|unknown revision|died/)
  await assert.rejects(() => listCommitFiles(repo, bad), /bad object|unknown revision|died|invalid/)
})

test('正常：refs 限定（all / current / 指定分支）', async () => {
  const { repo, shas } = await buildForkMerge()
  // 指定 feat：最新为 c2
  const featPage = await loadGraph(repo, { refs: 'feat' })
  assert.equal(featPage.commits[0].sha, shas.c2)
  assert.equal(featPage.commits.length, 2)
  // current（HEAD=main）：最新为 merge
  const curPage = await loadGraph(repo, { refs: 'current' })
  assert.equal(curPage.commits[0].sha, shas.merge)
  assert.equal(curPage.commits.length, 4)
  // all（默认）：全部 refs
  const allPage = await loadGraph(repo, { refs: 'all' })
  assert.equal(allPage.commits.length, 4)
})

test('正常：搜索 --grep 与 --author 组合、大小写开关', async () => {
  const { repo } = await buildForkMerge()
  // 命中 message
  const byMsg = await loadGraph(repo, { search: { text: '新增' } })
  assert.equal(byMsg.commits.length, 1)
  assert.equal(byMsg.commits[0].message, 'feat: 新增 b')
  // 命中 author
  const byAuthor = await loadGraph(repo, { search: { text: '主干部署', fields: ['author'] } })
  assert.equal(byAuthor.commits.length, 1)
  assert.equal(byAuthor.commits[0].sha, (await loadGraph(repo, { refs: 'current' })).commits[1].sha)
  // 组合：同一文本同时映射 --grep 与 --author，git 语义为 AND——'新增' 非作者名，0 命中
  const both = await loadGraph(repo, { search: { text: '新增', fields: ['message', 'author'] } })
  assert.equal(both.commits.length, 0)
  // 大小写不敏感开关：'FEAT' 命中 'feat: 新增 b' 与 'merge: 合并 feat'
  const ci = await loadGraph(repo, { search: { text: 'FEAT', caseSensitive: false } })
  assert.equal(ci.commits.length, 2)
  const cs = await loadGraph(repo, { search: { text: 'FEAT', caseSensitive: true } })
  assert.equal(cs.commits.length, 0)
})

test('正常：cursor 分页（limit 2 → 下一页续取）', async () => {
  const { repo, shas } = await buildForkMerge()
  const page1 = await loadGraph(repo, { limit: 2 })
  assert.equal(page1.commits.length, 2)
  assert.equal(page1.commits[0].sha, shas.merge)
  assert.equal(typeof page1.nextCursor, 'number')
  const page2 = await loadGraph(repo, { limit: 2, cursor: page1.nextCursor })
  assert.equal(page2.commits.length, 2)
  assert.equal(page2.commits[0].sha, shas.c2)
  assert.equal(page2.nextCursor, null)
  // 两页拼接无重复
  const all = [...page1.commits, ...page2.commits].map((c) => c.sha)
  assert.equal(new Set(all).size, 4)
})

test('正常：WIP 文件列表与 diff（sha="WIP" 走工作区 diff）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'wipd'))
  await writeFile(join(repo, 'a.txt'), 'hello\n新增行\n')
  const { files } = await listCommitFiles(repo, 'WIP')
  assert.equal(files.length, 1)
  assert.equal(files[0].path, 'a.txt')
  assert.equal(files[0].add, 1)
  const diff = await sliceCommitDiff(repo, 'WIP', 'a.txt')
  assert.equal(diff.hunks.length, 1)
  assert.ok(diff.hunks[0].lines.some((l) => l.startsWith('+新增行')))
})
