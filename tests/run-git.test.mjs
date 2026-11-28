// TC-007: the worker's read-only git subcommand allowlist.
// Target: worker/run-git.mjs (buildGitArgs assembly + runGit execution)
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { buildGitArgs, runGit } from '../worker/run-git.mjs'
import { tmpRoot, cleanup, initRepo } from './helpers.mjs'

after(async () => {
  await cleanup()
})

test('TC-007-1 正常：白名单子命令执行且全命令注入 --no-optional-locks', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r'))
  const out = await runGit(repo, 'log', ['--oneline'])
  assert.match(out, /初始提交/)
  // Assembly pure function: the global --no-optional-locks option sits before the subcommand
  assert.deepEqual(buildGitArgs('log', ['-n', '1']), ['--no-optional-locks', 'log', '-n', '1'])
  assert.deepEqual(buildGitArgs('status', []), ['--no-optional-locks', 'status'])
})

test('TC-007-2 边界：白名单子命令带危险 flag（--exec / --output / --ext-diff）被参数黑名单拒绝', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r'))
  for (const danger of [
    ['--exec', 'touch', '/tmp/pwned'],
    ['--exec=touch', '/tmp/pwned'],
    ['--output=/tmp/leak'],
    ['--output', '/tmp/leak'],
    ['--ext-diff']
  ]) {
    await assert.rejects(
      () => runGit(repo, 'log', danger),
      (error) => {
        assert.match(error.message, /blocklist|refus/)
        return true
      },
      `应拒绝参数 ${danger.join(' ')}`
    )
  }
})

test('TC-007-3 异常：非白名单子命令抛错，不静默', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r'))
  for (const sub of ['push', 'checkout', 'config', 'commit', 'reset', 'clean', 'rm']) {
    await assert.rejects(
      () => runGit(repo, sub, []),
      (error) => {
        assert.match(error.message, /allowlist/)
        return true
      },
      `应拒绝子命令 ${sub}`
    )
  }
})

test('异常：git 非零退出时抛错并携带 stderr 摘要', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r'))
  await assert.rejects(
    () => runGit(repo, 'log', ['--oneline', 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef']),
    (error) => {
      assert.match(error.message, /bad object|unknown revision|died/)
      return true
    }
  )
})

test('边界：全部白名单子命令可执行（log/show/diff/diff-tree/status/for-each-ref/rev-list/rev-parse/ls-files）', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'r'))
  for (const sub of ['log', 'show', 'diff', 'diff-tree', 'status', 'for-each-ref', 'rev-list', 'rev-parse', 'ls-files']) {
    const out = await runGit(repo, sub, ['HEAD'])
    assert.equal(typeof out, 'string', `${sub} 应正常返回字符串`)
  }
})
