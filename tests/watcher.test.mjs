// TC-014：.git 监视去抖与 worker 推送。
// 被测对象：worker/watcher.mjs#createRepoWatcher
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createRepoWatcher } from '../worker/watcher.mjs'
import { commonDirFor } from '../worker/main.mjs'
import { gitDirFor } from '../worker/repo-scan.mjs'
import { tmpRoot, cleanup, git, initRepo, GIT_ENV } from './helpers.mjs'

after(async () => {
  await cleanup()
})

/** 等待条件成立（轮询），超时抛错。 */
async function waitFor(predicate, timeoutMs = 4000, stepMs = 50) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (predicate()) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  assert.fail('等待条件超时')
}

/** 在 repo 做一次提交（触发 HEAD/refs/index 变化）。 */
async function touch(repo) {
  await writeFile(join(repo, `w${Date.now()}.txt`), '变更\n')
  await git(repo, 'add', '.')
  await git(repo, 'commit', '-m', `变更 ${Math.random()}`)
}

test('TC-014-1 正常：HEAD 变更 → 去抖后推送一次（携带 repoKey/revision）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r1'))
  const events = []
  const watcher = createRepoWatcher({ onChanged: (repoKey, revision) => events.push({ repoKey, revision }), debounceMs: 80 })
  watcher.watch('repo-1', join(repo, '.git'))
  await touch(repo)
  await waitFor(() => events.length >= 1)
  assert.equal(events[0].repoKey, 'repo-1')
  assert.match(events[0].revision, /ref: refs\/heads\/main|^[0-9a-f]{40}$/)
  watcher.dispose()
})

test('TC-014-2 边界：连发多次变更只推送一次', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r2'))
  let count = 0
  const watcher = createRepoWatcher({ onChanged: () => { count += 1 }, debounceMs: 200 })
  watcher.watch('repo-2', join(repo, '.git'))
  await touch(repo)
  await touch(repo)
  await touch(repo)
  // 去抖窗口结束后应只有一次推送
  await new Promise((resolve) => setTimeout(resolve, 700))
  assert.equal(count, 1)
  watcher.dispose()
})

test('TC-014-2 边界：仓库删除时清理监听（不再推送、无异常）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r3'))
  const events = []
  const watcher = createRepoWatcher({ onChanged: (repoKey, revision) => events.push({ repoKey, revision }), debounceMs: 80 })
  watcher.watch('repo-3', join(repo, '.git'))
  await rm(repo, { recursive: true, force: true })
  await waitFor(() => Object.keys(watcher.status()).length === 0)
  const before = events.length
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(events.length, before, '删除后不应再推送')
  watcher.dispose()
})

test('TC-014-3 异常：fs.watch 不可用（目标不存在）时显式降级标记', async () => {
  const root = await tmpRoot()
  const watcher = createRepoWatcher({ onChanged: () => {}, debounceMs: 50 })
  watcher.watch('repo-bad', join(root, 'not-exist', '.git'))
  const st = watcher.status()['repo-bad']
  assert.ok(st, '降级状态应登记')
  assert.equal(st.degraded, true)
  assert.ok(typeof st.reason === 'string' && st.reason.length > 0, '降级原因应非空')
  watcher.dispose()
})

test('边界：unwatch 主动清理后不再推送', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r4'))
  let count = 0
  const watcher = createRepoWatcher({ onChanged: () => { count += 1 }, debounceMs: 60 })
  watcher.watch('repo-4', join(repo, '.git'))
  watcher.unwatch('repo-4')
  await touch(repo)
  await new Promise((resolve) => setTimeout(resolve, 400))
  assert.equal(count, 0)
  watcher.dispose()
})

test('边界：重复 watch 同一 repoKey 只保留一套监听', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r5'))
  let count = 0
  const watcher = createRepoWatcher({ onChanged: () => { count += 1 }, debounceMs: 150 })
  watcher.watch('repo-5', join(repo, '.git'))
  watcher.watch('repo-5', join(repo, '.git'))
  await touch(repo)
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.equal(count, 1)
  watcher.dispose()
})

test('边界：index 变化（git add 未提交）也触发推送', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r6'))
  const events = []
  const watcher = createRepoWatcher({ onChanged: (repoKey) => events.push(repoKey), debounceMs: 80 })
  watcher.watch('repo-6', join(repo, '.git'))
  await writeFile(join(repo, 'staged.txt'), 's\n')
  await git(repo, 'add', '.')
  await waitFor(() => events.length >= 1)
  assert.equal(events[0], 'repo-6')
  watcher.dispose()
})

test('边界：内容未变的伪事件不推送（index 仅 mtime 变化 / HEAD 重写同内容）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r7'))
  let count = 0
  const watcher = createRepoWatcher({ onChanged: () => { count += 1 }, debounceMs: 100 })
  watcher.watch('repo-7', join(repo, '.git'))
  await new Promise((resolve) => setTimeout(resolve, 300))
  // 伪事件一：index 字节不变仅刷新 mtime（等价宿主 git status 刷 stat 缓存）
  const indexPath = join(repo, '.git', 'index')
  const indexBytes = await readFile(indexPath)
  const stale = new Date(Date.now() - 60_000)
  await utimes(indexPath, stale, stale)
  await writeFile(indexPath, indexBytes)
  // 伪事件二：HEAD 重写同内容
  const headPath = join(repo, '.git', 'HEAD')
  const headBytes = await readFile(headPath)
  await writeFile(headPath, headBytes)
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.equal(count, 0, '内容未变的伪事件不应推送')
  // 真实变更（提交）仍推送
  await touch(repo)
  await waitFor(() => count >= 1)
  assert.equal(count, 1)
  watcher.dispose()
})

test('边界：链接工作树提交（分支 ref 在主仓 common dir）也触发推送', async () => {
  const root = await tmpRoot()
  const mainRepo = await initRepo(join(root, 'r8'))
  // 建链接工作树：其分支 ref 位于主仓 .git/refs，HEAD/index 位于工作树 gitdir（D-011）
  const wtPath = join(root, 'r8-wt')
  await git(mainRepo, 'worktree', 'add', '-b', 'wt-branch', wtPath)
  const events = []
  const watcher = createRepoWatcher({ onChanged: (repoKey) => events.push(repoKey), debounceMs: 80 })
  const wtGitDir = await gitDirFor(wtPath)
  assert(wtGitDir !== null, '工作树 gitdir 应可解析')
  const commonDir = await commonDirFor(wtGitDir)
  assert.notEqual(commonDir, wtGitDir, '链接工作树 commonDir 应不同于工作树 gitdir')
  watcher.watch('repo-wt', wtGitDir, commonDir)
  await touch(wtPath)
  await waitFor(() => events.length >= 1)
  assert.equal(events[0], 'repo-wt')
  watcher.dispose()
  await git(mainRepo, 'worktree', 'remove', '--force', wtPath)
})

void once
void GIT_ENV
