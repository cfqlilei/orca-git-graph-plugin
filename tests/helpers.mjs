// 测试夹具：用真实 git 命令在临时目录构建仓库，teardown 统一清理。
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

/** 待清理的临时目录登记表。 */
const pending = new Set()

/** 创建本次测试专用临时根目录。 */
export async function tmpRoot() {
  const dir = await mkdtemp(join(tmpdir(), 'ggp-'))
  pending.add(dir)
  return dir
}

/** 全部临时目录清理（每个测试文件 after 钩子调用）。 */
export async function cleanup() {
  for (const dir of pending) {
    await rm(dir, { recursive: true, force: true })
  }
  pending.clear()
}

/** 固定身份与时间的 git 环境变量，保证提交可复现。 */
export const GIT_ENV = {
  GIT_AUTHOR_NAME: '测试作者',
  GIT_AUTHOR_EMAIL: 'tester@example.com',
  GIT_COMMITTER_NAME: '测试作者',
  GIT_COMMITTER_EMAIL: 'tester@example.com',
  GIT_AUTHOR_DATE: '2026-11-01T10:00:00+08:00',
  GIT_COMMITTER_DATE: '2026-11-01T10:00:00+08:00'
}

/**
 * 在 dir 执行 git 命令（继承固定身份环境）。
 * @param {string} dir 工作目录
 * @param {string[]} args git 参数
 */
export async function git(dir, ...args) {
  const { stdout } = await exec('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV } })
  return stdout
}

/** 初始化仓库并提交一个文件，返回仓库目录。 */
export async function initRepo(dir) {
  await mkdir(dir, { recursive: true })
  await git(dir, 'init', '-b', 'main')
  await writeFile(join(dir, 'a.txt'), 'hello\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', '初始提交')
  return dir
}
