// TC-013: paging protocol and message budget edges (the graph-page adaptive page-size part).
// Target: worker/graph-page.mjs page budget (default 100 rows, serialized >56KB halves automatically)
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { loadGraph, PAGE_DEFAULT_LIMIT, PAGE_MAX_BYTES } from '../worker/graph-page.mjs'
import { tmpRoot, cleanup, git, initRepo } from './helpers.mjs'

after(async () => {
  await cleanup()
})

/** Create n commits, each carrying a message of the given size. */
async function commitsWith(repo, n, messageSize) {
  for (let i = 0; i < n; i++) {
    await writeFile(join(repo, `f${i}.txt`), `内容 ${i}\n`)
    await git(repo, 'add', '.')
    const padding = 'x'.repeat(Math.max(0, messageSize - 20)) + ` 第${i}号`
    await git(repo, 'commit', '-m', `提交${padding}`)
  }
}

test('TC-013-1 正常：默认页 100 条、页预算常量为 56KB', async () => {
  assert.equal(PAGE_DEFAULT_LIMIT, 100)
  assert.equal(PAGE_MAX_BYTES, 56 * 1024)
})

test('TC-013-1 正常：默认页 100 条序列化 ≤56KB', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'std'))
  await commitsWith(repo, 150, 60)
  const { commits, nextCursor } = await loadGraph(repo, {})
  assert.equal(commits.length, 100)
  assert.ok(Buffer.byteLength(JSON.stringify(commits), 'utf8') <= 56 * 1024)
  assert.equal(nextCursor, 100)
})

test('TC-013-1 正常：超限自动减半（大 message 下页收缩）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'big'))
  // Each message is ~1.5KB → the default 100 rows far exceed 56KB; the halving sequence shrinks the page to ≤56KB
  await commitsWith(repo, 64, 1500)
  const { commits } = await loadGraph(repo, {})
  assert.ok(commits.length < 64, `页应收缩，实际 ${commits.length}`)
  assert.ok(Buffer.byteLength(JSON.stringify(commits), 'utf8') <= 56 * 1024)
  assert.ok([50, 25, 12, 6, 3, 1].includes(commits.length), `收缩档位应为减半序列，实际 ${commits.length}`)
})

test('TC-013-2 边界：单提交超大 message 页收缩到 1 条仍不超限', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'huge'))
  // Two ~45KB oversized messages: the whole page exceeds 56KB, shrinking to 1 row stays ≤56KB
  await commitsWith(repo, 2, 45 * 1024)
  const { commits } = await loadGraph(repo, {})
  assert.equal(commits.length, 1)
  assert.ok(Buffer.byteLength(JSON.stringify(commits), 'utf8') <= 56 * 1024)
})

test('TC-013-3 异常：cursor 失效（超过总数）返回空页+新 revision，不报错', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'cursor'))
  await commitsWith(repo, 3, 30)
  const { commits, nextCursor, revision } = await loadGraph(repo, { cursor: 999, limit: 10 })
  assert.deepEqual(commits, [])
  assert.equal(nextCursor, null)
  assert.match(revision, /^[0-9a-f]{40}$/)
})
