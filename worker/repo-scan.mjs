// 仓库扫描（方案 §6.3.3「worker 仓库扫描命令 repos.scan」，TC-005）。
// 纯文件系统发现：BFS 深度 ≤3（根为第 0 级，即根、1、2、3 级目录均做仓库判定，4 级不进入），
// 识别 .git 目录 / gitfile 指针（worktree 指针与 submodule 同形态），
// 不调用 git 子进程：分支与 HEAD 直接读 gitdir 文件；ahead/behind/未提交数由
// branches.list 与 wip.status 数据命令承担，扫描保持零子进程、毫秒级。
import { readdir, readFile, stat, realpath } from 'node:fs/promises'
import { join, relative, resolve, sep, dirname } from 'node:path'

/** 仓库判定最大深度：第 3 级子目录内的仓库仍可发现，第 4 级不进入。 */
const MAX_DEPTH = 3
/** 忽略清单：这些目录名不进入、不向下递归。 */
const IGNORED_NAMES = new Set(['node_modules', '.tmp'])

/**
 * 判定目录名是否忽略（隐藏目录忽略，.git 名本身用于仓库判定不在此列）。
 * @param {string} name 目录名
 */
function isIgnoredDir(name) {
  return IGNORED_NAMES.has(name) || (name.startsWith('.') && name !== '.git')
}

/**
 * 读取 gitfile 内容并解析 gitdir 目标路径。
 * @param {string} gitfilePath .git 文件路径
 * @returns {Promise<string|null>} gitdir 路径；文件内容不是合法 gitfile 时返回 null
 */
async function readGitfileTarget(gitfilePath) {
  let text
  try {
    text = await readFile(gitfilePath, 'utf8')
  } catch {
    return null
  }
  const match = /^gitdir:\s*(.+)$/m.exec(text.trim())
  return match ? match[1].trim() : null
}

/**
 * 读取 worktree gitdir 的 commondir（共享对象/refs 的主 gitdir）。
 * linked worktree 的 refs/heads 等共享 ref 存于 commondir，HEAD 等每工作树 ref 存于本 gitdir。
 * @param {string} gitDir gitdir 路径
 * @returns {Promise<string|null>} commondir 路径；非 worktree（无 commondir 文件）返回 null
 */
async function readCommonDir(gitDir) {
  let text
  try {
    text = (await readFile(join(gitDir, 'commondir'), 'utf8')).trim()
  } catch {
    return null
  }
  return resolve(gitDir, text)
}

/**
 * 读取仓库分支与 HEAD 提交（纯文件读取，loose ref 与 packed-refs 两种标准存储均支持）。
 * @param {string} gitDir gitdir 路径（gitfile 场景为解析后的真实 gitdir）
 * @returns {Promise<{branch: string|null, head: string|null}>}
 */
async function readBranchAndHead(gitDir) {
  let headText
  try {
    headText = (await readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
  } catch {
    return { branch: null, head: null }
  }
  // 分离头指针：HEAD 直接是 40 位 sha
  if (!headText.startsWith('ref:')) {
    return { branch: null, head: /^[0-9a-f]{40}$/.test(headText) ? headText : null }
  }
  const ref = headText.slice(4).trim()
  const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref
  // ref 查找目录：本 gitdir 优先，worktree 场景再查 commondir（共享 ref 所在）
  const commonDir = await readCommonDir(gitDir)
  const refDirs = commonDir ? [gitDir, commonDir] : [gitDir]
  for (const dir of refDirs) {
    try {
      const sha = (await readFile(join(dir, ref), 'utf8')).trim()
      if (/^[0-9a-f]{40}$/.test(sha)) {
        return { branch, head: sha }
      }
    } catch {
      // loose ref 不在此目录，继续
    }
    try {
      const packed = await readFile(join(dir, 'packed-refs'), 'utf8')
      for (const line of packed.split('\n')) {
        const match = /^([0-9a-f]{40}) (.+)$/.exec(line.trim())
        if (match && match[2] === ref) {
          return { branch, head: match[1] }
        }
      }
    } catch {
      // packed-refs 不存在：unborn 分支（暂存区无提交）
    }
  }
  return { branch, head: null }
}

/**
 * 判定 gitdir 是否 submodule（位于某父仓 .git/modules/ 下）。
 * linked worktree 位于 .git/worktrees/ 下，不算 submodule。
 * @param {string} gitDir 解析后的真实 gitdir 路径
 */
function isSubmoduleGitdir(gitDir) {
  const parts = gitDir.split(sep)
  const modulesIdx = parts.lastIndexOf('modules')
  return modulesIdx > 0 && parts[modulesIdx - 1] === '.git'
}

/**
 * 判定单个目录是否仓库，是则返回登记行，否则返回 null；gitfile 异常记入 errors。
 * @param {string} dirPath 目录路径
 * @param {string} relPath 相对扫描根路径（分隔符 /）
 * @param {string} name 目录名
 * @param {string[]} errors 异常登记表
 */
async function detectRepo(dirPath, relPath, name, errors) {
  const dotGit = join(dirPath, '.git')
  let gitDir = null
  let submodule = false
  try {
    const st = await stat(dotGit)
    if (st.isDirectory()) {
      gitDir = dotGit
    } else if (st.isFile()) {
      // gitfile：解析 gitdir 指针（worktree 指针与 submodule 同形态）；相对路径相对 .git 文件所在目录
      const raw = await readGitfileTarget(dotGit)
      if (!raw) {
        errors.push(`gitfile 内容非法，跳过 ${relPath}`)
        return null
      }
      const target = resolve(dirname(dotGit), raw)
      const targetStat = await stat(target).catch(() => null)
      if (!targetStat || !targetStat.isDirectory()) {
        errors.push(`gitfile 指向不存在的 gitdir（${target}），跳过 ${relPath}`)
        return null
      }
      gitDir = target
      submodule = isSubmoduleGitdir(target)
    }
  } catch {
    // 无 .git：普通目录
  }
  if (!gitDir) {
    return null
  }
  const { branch, head } = await readBranchAndHead(gitDir)
  return { key: dirPath, name, relPath, branch, head, isSubmodule: submodule }
}

/**
 * 解析仓库工作目录对应的真实 gitdir（watcher 监听目标）。
 * @param {string} repoPath 仓库工作目录（repos.scan 返回的 key）
 * @returns {Promise<string|null>} gitdir 路径；.git 不存在或 gitfile 目标失效返回 null
 */
export async function gitDirFor(repoPath) {
  const dotGit = join(repoPath, '.git')
  try {
    const st = await stat(dotGit)
    if (st.isDirectory()) {
      return dotGit
    }
    if (st.isFile()) {
      const raw = await readGitfileTarget(dotGit)
      if (!raw) {
        return null
      }
      const target = resolve(dirname(dotGit), raw)
      const targetStat = await stat(target).catch(() => null)
      return targetStat && targetStat.isDirectory() ? target : null
    }
  } catch {
    // 无 .git
  }
  return null
}

/**
 * BFS 扫描 root 下深度 ≤3 的 git 仓库（含 root 自身）。
 * @param {string} root 扫描根（工作树根路径）
 * @returns {Promise<{repos: Array<{key: string, name: string, relPath: string, branch: string|null, head: string|null, isSubmodule: boolean}>, errors: string[]}>}
 *   key 为真实路径（去重键）；relPath 相对 root（分隔符统一 /）；errors 记录 gitfile 指向不存在等异常（跳过不中断）
 */
export async function scanRepos(root) {
  const repos = []
  const errors = []
  /** 真实路径去重表。 */
  const seen = new Set()
  const rootReal = await realpath(root)

  // 扫描根本身：根仓登记 relPath ''
  const rootRow = await detectRepo(rootReal, '', rootReal.split(sep).pop(), errors)
  if (rootRow) {
    seen.add(rootReal)
    repos.push(rootRow)
  }

  // BFS：队列元素为待扫描目录 {dir, depth}；扫描 depth 目录即对其子目录（depth+1 级）做仓库判定
  const queue = [{ dir: rootReal, depth: 0 }]
  while (queue.length > 0) {
    const { dir, depth } = queue.shift()
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      errors.push(`目录不可读 ${dir}: ${error.message}`)
      continue
    }
    for (const entry of entries) {
      if (isIgnoredDir(entry.name)) {
        continue
      }
      // 目录候选：真目录或指向目录的符号链接（按真实路径去重，天然防环）
      let isDir = entry.isDirectory()
      if (entry.isSymbolicLink() && !isDir) {
        try {
          isDir = (await stat(join(dir, entry.name))).isDirectory()
        } catch {
          continue
        }
      }
      if (!isDir) {
        continue
      }
      const childPath = join(dir, entry.name)
      const childReal = await realpath(childPath)
      if (!seen.has(childReal)) {
        const row = await detectRepo(childPath, relative(rootReal, childReal).split(sep).join('/'), entry.name, errors)
        if (row) {
          seen.add(childReal)
          repos.push(row)
        }
      }
      // 子目录深度未超限则入队继续向下（仓库内部还可能嵌套独立仓库）
      if (depth + 1 < MAX_DEPTH) {
        queue.push({ dir: childPath, depth: depth + 1 })
      }
    }
  }
  return { repos, errors }
}
