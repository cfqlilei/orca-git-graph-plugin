// TC-005: repository scan depth and ignore rules.
// Target: worker/repo-scan.mjs#scanRepos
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
 * Build the main fixture: the root repo (the scan root itself) + 2-/3-level child repos + a
 * submodule + a worktree pointer repo. Depth convention: root = level 0; root/team/nested2 is
 * level 2; root/p1/p2/nested3 is level 3.
 */
async function buildMainFixture() {
  const root = await tmpRoot()
  await initRepo(root)
  // Level-2 plain child repo
  const nested2 = await initRepo(join(root, 'team', 'nested2'))
  // Level-3 plain child repo
  await initRepo(join(root, 'p1', 'p2', 'nested3'))
  // A real submodule (.git is a gitfile pointing into the root repo's .git/modules/...)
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
  // A worktree pointer repo (.git is a gitfile pointing into the root repo's .git/worktrees/...)
  await git(root, 'worktree', 'add', join(root, 'wt-branch'), '-b', 'wt1')
  return { root, nested2 }
}

test('TC-005-1 正常：根仓/2级/3级子仓/gitfile 指针仓全部发现，isSubmodule 标记正确', async () => {
  const { root } = await buildMainFixture()
  const { repos, errors } = await scanRepos(root)
  const relPaths = repos.map((r) => r.relPath).sort()
  assert.deepEqual(relPaths, ['', 'libs/nested2sm', 'p1/p2/nested3', 'team/nested2', 'wt-branch'])
  const byPath = Object.fromEntries(repos.map((r) => [r.relPath, r]))
  // Submodule detection: a gitfile under .git/modules is true; one under .git/worktrees (wt-branch) or a plain dir is false
  assert.equal(byPath['libs/nested2sm'].isSubmodule, true)
  assert.equal(byPath[''].isSubmodule, false)
  assert.equal(byPath['team/nested2'].isSubmodule, false)
  assert.equal(byPath['wt-branch'].isSubmodule, false)
  // Branch and HEAD: root repo main; worktree repo wt1; HEADs are 40-hex shas
  assert.equal(byPath[''].branch, 'main')
  assert.equal(byPath['wt-branch'].branch, 'wt1')
  assert.match(byPath[''].head, /^[0-9a-f]{40}$/)
  assert.match(byPath['wt-branch'].head, /^[0-9a-f]{40}$/)
  // The submodule child row's branch is readable (main)
  assert.equal(byPath['libs/nested2sm'].branch, 'main')
  assert.equal(errors.length, 0)
})

test('TC-005-2 边界：4 级深度子仓不被扫；node_modules/.tmp 内仓库被忽略', async () => {
  const root = await tmpRoot()
  await initRepo(join(root, 'r'))
  // Level-4 depth: r(1)/l1(2)/l2(3)/l3(4) holds a .git, beyond depth 3
  await initRepo(join(root, 'r', 'l1', 'l2', 'l3'))
  // Repos inside node_modules / .tmp are ignored
  await initRepo(join(root, 'r', 'node_modules', 'pkg'))
  await initRepo(join(root, 'r', '.tmp', 'scratch'))
  const { repos } = await scanRepos(root)
  assert.deepEqual(repos.map((r) => r.relPath), ['r'])
})

test('TC-005-3 异常：gitfile 指向不存在目标时跳过记错，不中断整扫', async () => {
  const root = await tmpRoot()
  await initRepo(join(root, 'good'))
  // Broken pointer: .git is a gitfile but its target does not exist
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
