// TC-005：仓库扫描深度与忽略规则。
// 被测对象：worker/repo-scan.mjs#scanRepos
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { scanRepos } from '../worker/repo-scan.mjs'
import { tmpRoot, cleanup, git, initRepo } from './helpers.mjs'

after(async () => {
  await cleanup()
})

/**
 * 构建主夹具：根仓（扫描根本身）+ 2级/3级子仓 + submodule + worktree 指针仓。
 * 深度口径：根=0 级；root/team/nested2 为 2 级；root/p1/p2/nested3 为 3 级。
 */
async function buildMainFixture() {
  const root = await tmpRoot()
  await initRepo(root)
  // 2 级普通子仓
  const nested2 = await initRepo(join(root, 'team', 'nested2'))
  // 3 级普通子仓
  await initRepo(join(root, 'p1', 'p2', 'nested3'))
  // 真实 submodule（.git 为 gitfile，指向根仓 .git/modules/...）
  await writeFile(join(root, 'sm.txt'), 'x\n')
  await git(root, 'add', '.')
  await git(root, 'commit', '-m', '加入 submodule 前置提交')
  await git(
    root,
    '-c',
    'protocol.file.allow=always',
    'submodule',
    'add',
    '-b',
    'main',
    nested2,
    'libs/nested2sm'
  )
  await git(root, 'commit', '-m', '登记 submodule')
  // worktree 指针仓（.git 为 gitfile，指向根仓 .git/worktrees/...）
  await git(root, 'worktree', 'add', join(root, 'wt-branch'), '-b', 'wt1')
  return { root, nested2 }
}

test('TC-005-1 正常：根仓/2级/3级子仓/gitfile 指针仓全部发现，isSubmodule 标记正确', async () => {
  const { root } = await buildMainFixture()
  const { repos, errors } = await scanRepos(root)
  const relPaths = repos.map((r) => r.relPath).sort()
  assert.deepEqual(relPaths, ['', 'libs/nested2sm', 'p1/p2/nested3', 'team/nested2', 'wt-branch'])
  const byPath = Object.fromEntries(repos.map((r) => [r.relPath, r]))
  // submodule 判定：gitfile 指向 .git/modules 下为真，指向 .git/worktrees（wt-branch）与普通目录为假
  assert.equal(byPath['libs/nested2sm'].isSubmodule, true)
  assert.equal(byPath[''].isSubmodule, false)
  assert.equal(byPath['team/nested2'].isSubmodule, false)
  assert.equal(byPath['wt-branch'].isSubmodule, false)
  // 分支与 HEAD：根仓 main；worktree 仓 wt1；HEAD 为 40 位 sha
  assert.equal(byPath[''].branch, 'main')
  assert.equal(byPath['wt-branch'].branch, 'wt1')
  assert.match(byPath[''].head, /^[0-9a-f]{40}$/)
  assert.match(byPath['wt-branch'].head, /^[0-9a-f]{40}$/)
  // submodule 子仓行分支可读（main）
  assert.equal(byPath['libs/nested2sm'].branch, 'main')
  assert.equal(errors.length, 0)
})

test('TC-005-2 边界：4 级深度子仓不被扫；node_modules/.tmp 内仓库被忽略', async () => {
  const root = await tmpRoot()
  await initRepo(join(root, 'r'))
  // 4 级深度：r(1)/l1(2)/l2(3)/l3(4) 内含 .git，超出深度 3
  await initRepo(join(root, 'r', 'l1', 'l2', 'l3'))
  // node_modules / .tmp 内的仓库被忽略
  await initRepo(join(root, 'r', 'node_modules', 'pkg'))
  await initRepo(join(root, 'r', '.tmp', 'scratch'))
  const { repos } = await scanRepos(root)
  assert.deepEqual(repos.map((r) => r.relPath), ['r'])
})

test('TC-005-3 异常：gitfile 指向不存在目标时跳过记错，不中断整扫', async () => {
  const root = await tmpRoot()
  await initRepo(join(root, 'good'))
  // 坏指针：.git 为 gitfile 但目标不存在
  const broken = join(root, 'broken')
  await mkdir(broken)
  await writeFile(join(broken, '.git'), 'gitdir: /nonexistent/gitdir\n')
  const { repos, errors } = await scanRepos(root)
  assert.deepEqual(repos.map((r) => r.relPath), ['good'])
  assert.equal(errors.length, 1)
  assert.match(errors[0], /broken/)
})

test('边界：空目录扫描返回空列表', async () => {
  const root = await tmpRoot()
  const { repos, errors } = await scanRepos(root)
  assert.deepEqual(repos, [])
  assert.deepEqual(errors, [])
})

test('边界：同名仓库按真实路径去重（符号链接指向同一仓）', async () => {
  const root = await tmpRoot()
  const real = await initRepo(join(root, 'real-repo'))
  const { symlink } = await import('node:fs/promises')
  await symlink(real, join(root, 'link-repo'))
  const { repos } = await scanRepos(root)
  assert.equal(repos.length, 1)
  assert.equal(repos[0].relPath, 'real-repo')
})

test('边界：detached HEAD 仓库 branch 为 null、head 为 sha', async () => {
  const root = await tmpRoot()
  const repo = await initRepo(join(root, 'detached'))
  const sha = (await git(repo, 'rev-parse', 'HEAD')).trim()
  await git(repo, 'checkout', '--detach', 'HEAD')
  const { repos } = await scanRepos(root)
  assert.equal(repos[0].branch, null)
  assert.equal(repos[0].head, sha)
})

test('边界：暂存区无提交的新仓 branch 为 main、head 为 null', async () => {
  const root = await tmpRoot()
  const dir = join(root, 'unborn')
  await mkdir(dir)
  await git(dir, 'init', '-b', 'main')
  const { repos } = await scanRepos(root)
  assert.equal(repos.length, 1)
  assert.equal(repos[0].branch, 'main')
  assert.equal(repos[0].head, null)
})

test('边界：隐藏目录内的仓库不扫（隐藏目录忽略，.git 判定除外）', async () => {
  const root = await tmpRoot()
  await initRepo(join(root, 'visible'))
  await initRepo(join(root, '.hidden'))
  const { repos } = await scanRepos(root)
  assert.deepEqual(repos.map((r) => r.relPath), ['visible'])
})
