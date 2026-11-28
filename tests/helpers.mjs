// Test fixtures: build repositories with real git commands in temp dirs; teardown cleans up centrally.
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

/** Registry of temp dirs pending cleanup. */
const pending = new Set()

/** Create a temp root directory dedicated to this test run. */
export async function tmpRoot() {
  const dir = await mkdtemp(join(tmpdir(), 'ggp-'))
  pending.add(dir)
  return dir
}

/** Clean up every temp dir (called from each test file's after hook). */
export async function cleanup() {
  for (const dir of pending) {
    await rm(dir, { recursive: true, force: true })
  }
  pending.clear()
}

/** Git env with fixed identity and timestamps so commits reproduce. */
export const GIT_ENV = {
  GIT_AUTHOR_NAME: '测试作者',
  GIT_AUTHOR_EMAIL: 'tester@example.com',
  GIT_COMMITTER_NAME: '测试作者',
  GIT_COMMITTER_EMAIL: 'tester@example.com',
  GIT_AUTHOR_DATE: '2026-11-01T10:00:00+08:00',
  GIT_COMMITTER_DATE: '2026-11-01T10:00:00+08:00'
}

/**
 * Run a git command in dir (inheriting the fixed identity env).
 * @param {string} dir working directory
 * @param {string[]} args git arguments
 */
export async function git(dir, ...args) {
  const { stdout } = await exec('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV } })
  return stdout
}

/** Initialize a repository with one committed file and return the repo dir. */
export async function initRepo(dir) {
  await mkdir(dir, { recursive: true })
  await git(dir, 'init', '-b', 'main')
  await writeFile(join(dir, 'a.txt'), 'hello\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', '初始提交')
  return dir
}
