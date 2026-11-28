// 只读 git 执行器（方案 §6.3.3「worker 数据命令面与只读 git 子命令白名单」，TC-007）。
// 双约束：子命令白名单 + 危险参数黑名单；全命令注入 --no-optional-locks 避免与宿主 git 抢锁。
// 白名单外 / 黑名单命中 / git 非零退出：直接抛错（不静默、不兜底）。
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

/** 只读子命令白名单（子命令级封闭集）。 */
const SUBCOMMAND_WHITELIST = new Set([
  'log',
  'show',
  'diff',
  'diff-tree',
  'status',
  'for-each-ref',
  'rev-list',
  'rev-parse',
  'ls-files'
])

/** 危险参数黑名单（前缀匹配）：可执行外部命令、调外部 diff、写文件。 */
const ARG_BLACKLIST_PREFIXES = ['--exec', '--output', '--ext-diff', '--upload-pack', '--receive-pack']

/** stderr 摘要最大长度（错误信息不无限放大）。 */
const STDERR_SUMMARY_MAX = 500

/**
 * 拼装完整 git 参数：全局选项 --no-optional-locks 在子命令之前。
 * @param {string} subcommand 白名单内的子命令
 * @param {string[]} args 子命令参数
 */
export function buildGitArgs(subcommand, args) {
  if (!SUBCOMMAND_WHITELIST.has(subcommand)) {
    throw new Error(`git 子命令不在白名单内，拒绝执行：${subcommand}（白名单：${[...SUBCOMMAND_WHITELIST].join(' ')}）`)
  }
  for (const arg of args) {
    if (typeof arg !== 'string') {
      throw new Error(`git 参数必须为字符串，拒绝执行：${String(arg)}`)
    }
    if (ARG_BLACKLIST_PREFIXES.some((prefix) => arg === prefix || arg.startsWith(`${prefix}=`))) {
      throw new Error(`git 参数命中黑名单（${arg}），拒绝执行`)
    }
  }
  return ['--no-optional-locks', subcommand, ...args]
}

/**
 * 执行只读 git 子命令，返回 stdout。
 * @param {string} cwd 仓库工作目录
 * @param {string} subcommand 白名单内的子命令
 * @param {string[]} args 子命令参数
 * @returns {Promise<string>} stdout
 * @throws 白名单/黑名单拒绝、git 非零退出（错误信息含 stderr 摘要）
 */
export async function runGit(cwd, subcommand, args = []) {
  const argv = buildGitArgs(subcommand, args)
  try {
    const { stdout } = await exec('git', argv, {
      cwd,
      maxBuffer: 32 * 1024 * 1024,
      env: process.env
    })
    return stdout
  } catch (error) {
    const stderr = typeof error.stderr === 'string' ? error.stderr : ''
    const summary = stderr.trim().slice(0, STDERR_SUMMARY_MAX) || `退出码 ${error.code ?? 'unknown'}`
    throw new Error(`git ${subcommand} 执行失败：${summary}`)
  }
}
