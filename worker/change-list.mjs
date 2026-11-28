// commit.files 与 wip.status（方案 §6.3.3 数据命令面，TC-006）。
// commit.files：diff-tree -r 双通道（--numstat 统计 + --name-status 状态）按路径对齐；
// wip.status：status --porcelain=v2 -z --branch 机读解析。
import { runGit } from './run-git.mjs'

/**
 * 解析 -z NUL 分隔输出为块列表（过滤空块）。
 * @param {string} out 原始输出
 */
function splitNul(out) {
  return out.split('\0').filter((chunk) => chunk !== '')
}

/**
 * 解析 numstat 块为 Map<path, {add, del}>。
 * 输出形态：`add\tdel\tpath` 块；重命名（-M）为 `add\tdel\t`（路径字段为空）+ 旧路径块 + 新路径块。
 * @param {string} out diff-tree/diff 的 --numstat -z 输出
 */
function parseNumstat(out) {
  const chunks = splitNul(out)
  const statRe = /^(\d+|-)\t(\d+|-)\t(.*)$/s
  const stats = new Map()
  for (let i = 0; i < chunks.length; i += 1) {
    const match = statRe.exec(chunks[i])
    if (!match) {
      // 重命名旧路径块或脏数据：统计已计入，跳过
      continue
    }
    const value = {
      add: match[1] === '-' ? null : Number(match[1]),
      del: match[2] === '-' ? null : Number(match[2])
    }
    if (match[3] === '') {
      // 重命名 -z 形态：路径字段为空，随后两块为 旧路径/新路径，取新路径
      const newPath = chunks[i + 2]
      if (newPath !== undefined && !statRe.test(newPath) && !/^[0-9a-f]{40}$/.test(newPath)) {
        stats.set(newPath, value)
      }
      continue
    }
    stats.set(match[3], value)
  }
  return stats
}

/**
 * 解析 name-status -z 输出为 Map<path, status>。
 * 输出形态：NUL 分隔的 <status>\0<path> 交替块；重命名/复制（R###/C###）为
 * <status>\0<旧路径>\0<新路径> 三块；diff-tree 混入提交 sha 块（含 -m 多父分段），按 40 位十六进制识别跳过。
 * @param {string} out --name-status -z 输出
 */
function parseNameStatus(out) {
  const chunks = splitNul(out)
  const pairs = new Map()
  let i = 0
  while (i < chunks.length) {
    const chunk = chunks[i]
    if (/^[0-9a-f]{40}$/.test(chunk) || !/^[ADTMRC][0-9]*$/.test(chunk)) {
      // sha 块或非状态块（脏数据）跳过
      i += 1
      continue
    }
    const path = chunks[i + 1]
    if (path === undefined) {
      break
    }
    if (/^[RC]/.test(chunk)) {
      // 重命名/复制：旧路径在前、新路径在后，展示新路径
      const newPath = chunks[i + 2]
      if (newPath !== undefined && !/^[0-9a-f]{40}$/.test(newPath)) {
        pairs.set(newPath, chunk)
        i += 3
        continue
      }
    }
    pairs.set(path, chunk)
    i += 2
  }
  return pairs
}

/**
 * commit.files：单提交（或 WIP）的文件列表与 `+A ~M -D` 聚合。
 * @param {string} cwd 仓库工作目录
 * @param {string} sha 提交 sha；'WIP' 取工作区对 HEAD 的 diff
 * @returns {Promise<{files: Array<{path: string, status: 'A'|'M'|'D'|'T', add: number|null, del: number|null}>, summary: {add: number, mod: number, del: number}}>}
 */
export async function listCommitFiles(cwd, sha) {
  const isWip = sha === 'WIP'
  // -M 开启重命名识别（name-status 输出 R 相似度，如 R100）；WIP 走 git diff（默认已识别重命名）
  const revArgs = isWip ? ['HEAD'] : ['--root', '-m', '--first-parent', '-M', sha]
  const [numstatOut, statusOut] = await Promise.all([
    runGit(cwd, isWip ? 'diff' : 'diff-tree', ['-r', '-z', '--numstat', ...revArgs]),
    runGit(cwd, isWip ? 'diff' : 'diff-tree', ['-r', '-z', '--name-status', ...revArgs])
  ])
  const stats = parseNumstat(numstatOut)
  const statuses = parseNameStatus(statusOut)
  const files = []
  const summary = { add: 0, mod: 0, del: 0 }
  const paths = new Set([...stats.keys(), ...statuses.keys()])
  for (const path of paths) {
    const status = statuses.get(path) ?? 'M'
    const stat = stats.get(path) ?? { add: null, del: null }
    files.push({ path, status, add: stat.add, del: stat.del })
    if (status === 'A') {
      summary.add += 1
    } else if (status === 'D') {
      summary.del += 1
    } else {
      summary.mod += 1
    }
  }
  // 稳定排序：路径字典序（渲染确定性）
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { files, summary }
}

/** porcelain v2 各条目类型路径字段前的固定字段数（含类型与 XY 本身）。 */
const V2_PATH_FIELD_OFFSETS = { 1: 8, 2: 8, u: 10 }

/**
 * 提取 porcelain v2 条目行的路径（路径可含空格，按固定字段数切分）。
 * @param {string} line 条目行
 * @param {string} kind 条目类型（1/2/u）
 */
function v2Path(line, kind) {
  const offset = V2_PATH_FIELD_OFFSETS[kind] ?? 8
  const parts = line.split(' ')
  return parts.slice(offset).join(' ')
}

/**
 * wip.status：工作区状态（porcelain v2 -z 解析）。
 * @param {string} cwd 仓库工作目录
 * @returns {Promise<{files: Array<{path: string, staged: string|null, unstaged: string|null, untracked: boolean}>, summary: {add: number, mod: number, del: number}, branchInfo: {head: string|null, ahead: number|null, behind: number|null}}>}
 */
export async function loadWipStatus(cwd) {
  const out = await runGit(cwd, 'status', ['--porcelain=v2', '-z', '--branch'])
  const chunks = out.split('\0')
  const files = []
  const summary = { add: 0, mod: 0, del: 0 }
  const branchInfo = { head: null, ahead: null, behind: null }
  for (let i = 0; i < chunks.length; i++) {
    const line = chunks[i]
    if (line === '') {
      continue
    }
    // 分支头信息行
    if (line.startsWith('# branch.head ')) {
      branchInfo.head = line.slice('# branch.head '.length)
      continue
    }
    if (line.startsWith('# branch.ab ')) {
      const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(line)
      if (match) {
        branchInfo.ahead = Number(match[1])
        branchInfo.behind = Number(match[2])
      }
      continue
    }
    if (line.startsWith('#')) {
      continue
    }
    // 未跟踪条目：? <path>
    if (line.startsWith('? ')) {
      files.push({ path: line.slice(2), staged: null, unstaged: null, untracked: true })
      summary.add += 1
      continue
    }
    // 变更条目：1/2/u 开头；XY 两字符分别为 staged/unstaged（. 表示该侧无变更）
    const match = /^([12u]) (..) /.exec(line)
    if (!match) {
      continue
    }
    const [, kind, xy] = match
    const staged = xy[0] === '.' ? null : xy[0]
    const unstaged = xy[1] === '.' ? null : xy[1]
    let path = v2Path(line, kind)
    if (kind === '2') {
      // 重命名（-z）：本块为新路径，下一块为原路径；展示新路径，跳过原路径块
      i += 1
    }
    const unified = staged ?? unstaged ?? 'M'
    if (unified === 'A') {
      summary.add += 1
    } else if (unified === 'D') {
      summary.del += 1
    } else {
      summary.mod += 1
    }
    files.push({ path, staged, unstaged, untracked: false })
  }
  return { files, summary, branchInfo }
}
