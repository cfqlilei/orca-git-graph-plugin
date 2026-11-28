// graph.load 分页与 refs 聚合 + branches.list（方案 §6.3.3 数据命令面，TC-006 / TC-013）。
// git log 机读格式：--pretty=format 以 \x1f 分字段、\x1e 结行，-z 使记录 NUL 分隔、numstat 路径原样不转义。
import { runGit } from './run-git.mjs'

/** 默认每页提交数。 */
export const PAGE_DEFAULT_LIMIT = 100
/** 单页序列化字节预算（A-02 实测定参，56KB；超限自动减半）。 */
export const PAGE_MAX_BYTES = 56 * 1024

/**
 * 解析 git log -z --numstat 输出为提交行。
 * 记录形态：`<fields\x1e>\n<stat>\0<stat>\0…\0`（-z 记录终止符与 stat 分隔符均为 NUL，相邻产生空块）。
 * @param {string} out git log 原始输出
 * @returns {Array} CommitRow 列表（见 src/protocol.ts）
 */
function parseLogOutput(out) {
  const commits = []
  let current = null
  for (const chunk of out.split('\0')) {
    if (chunk === '') {
      continue
    }
    if (chunk.includes('\x1e')) {
      // 新提交记录块：fields 行 + 首条 numstat
      const end = chunk.indexOf('\x1e')
      const fields = chunk.slice(0, end).split('\x1f')
      const [sha, parentsRaw, refsRaw, message, author, email, date] = fields
      // refs 装饰展开：`HEAD -> main` 同时保留整体与分支名（GitLens 同款展示语义）
      const refs = []
      for (const ref of refsRaw === '' ? [] : refsRaw.split(', ')) {
        refs.push(ref)
        const headArrow = /^HEAD -> (.+)$/.exec(ref)
        if (headArrow && !refs.includes(headArrow[1])) {
          refs.push(headArrow[1])
        }
      }
      current = {
        sha,
        parents: parentsRaw === '' ? [] : parentsRaw.split(' '),
        refs,
        message,
        author,
        email,
        date,
        files: 0,
        add: 0,
        mod: 0,
        del: 0
      }
      commits.push(current)
      const statText = chunk.slice(end + 1).replace(/^\n/, '')
      if (statText !== '') {
        applyStat(current, statText)
      }
    } else if (current) {
      // 后续 numstat 块（或重命名 old/new 路径块：无 \t 时拼入上一条路径）
      applyStat(current, chunk)
    }
  }
  return commits
}

/**
 * 应用一条 numstat 到提交统计。
 * @param {object} commit 提交行
 * @param {string} statText `add\tdel\tpath` 文本；二进制为 `-` 计 0；无 \t 的块为重命名补路径（不重复计数）
 */
function applyStat(commit, statText) {
  const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(statText)
  if (!match) {
    // 重命名 -z 形态的 old/new 路径块：统计已在首块计过，跳过
    return
  }
  const add = match[1] === '-' ? 0 : Number(match[1])
  const del = match[2] === '-' ? 0 : Number(match[2])
  commit.files += 1
  commit.add += add
  commit.del += del
  if (add > 0 && del > 0) {
    commit.mod += 1
  }
}

/**
 * graph.load：加载一页提交。
 * @param {string} cwd 仓库工作目录
 * @param {{refs?: string, cursor?: number, limit?: number, search?: {text: string, caseSensitive?: boolean, fields?: Array<'message'|'author'>}}} opts
 * @returns {Promise<{commits: Array, nextCursor: number|null, revision: string|null}>}
 */
export async function loadGraph(cwd, opts = {}) {
  const cursor = typeof opts.cursor === 'number' && opts.cursor > 0 ? opts.cursor : 0
  const limit = typeof opts.limit === 'number' && opts.limit > 0 ? opts.limit : PAGE_DEFAULT_LIMIT
  const args = ['--date=iso-strict', '-z', '--numstat', '--parents', '--pretty=format:%H%x1f%P%x1f%D%x1f%s%x1f%an%x1f%ae%x1f%aI%x1e']
  // refs 限定：all（默认，全部 refs，GitLens All 语义）/ current（HEAD）/ 指定 rev
  if (opts.refs === undefined || opts.refs === 'all') {
    args.push('--all')
  } else if (opts.refs === 'current') {
    args.push('HEAD')
  } else {
    args.push(opts.refs)
  }
  // 搜索：message → --grep、author → --author（git 语义两者 AND）；大小写不敏感加 -i
  const search = opts.search
  if (search && typeof search.text === 'string' && search.text !== '') {
    const fields = search.fields && search.fields.length > 0 ? search.fields : ['message']
    if (fields.includes('message')) {
      args.push(`--grep=${search.text}`)
    }
    if (fields.includes('author')) {
      args.push(`--author=${search.text}`)
    }
    if (search.caseSensitive !== true) {
      args.push('-i')
    }
  }
  let window = limit
  let commits = []
  // 页预算：序列化超 56KB 自动减半，最小 1 条；每次多取 1 条探测是否还有下一页
  for (;;) {
    const pageArgs = [...args]
    if (cursor > 0) {
      pageArgs.push('--skip', String(cursor))
    }
    pageArgs.push('--max-count', String(window + 1))
    const out = await runGit(cwd, 'log', pageArgs)
    const fetched = dedupeBySha(parseLogOutput(out))
    const full = Math.min(fetched.length, window)
    commits = fetched.slice(0, full)
    if (commits.length <= 1 || Buffer.byteLength(JSON.stringify(commits), 'utf8') <= PAGE_MAX_BYTES) {
      // 满页且探测到第 window+1 条 → 还有下一页
      const more = fetched.length > window
      const nextCursor = more ? cursor + commits.length : null
      const revision = commits.length > 0 ? commits[0].sha : await headRevision(cwd)
      return { commits, nextCursor, revision }
    }
    window = Math.floor(window / 2)
  }
}

/** sha 去重（--all 与 HEAD 并列时同一提交可能出现两次）。 */
function dedupeBySha(commits) {
  const seen = new Set()
  return commits.filter((c) => {
    if (seen.has(c.sha)) {
      return false
    }
    seen.add(c.sha)
    return true
  })
}

/** 仓库 HEAD sha（空仓/分离失败返回 null）。 */
async function headRevision(cwd) {
  try {
    const out = await runGit(cwd, 'rev-parse', ['HEAD'])
    const sha = out.trim()
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null
  } catch {
    return null
  }
}

/**
 * branches.list：分支与 tag 列表（含 ahead/behind）。
 * @param {string} cwd 仓库工作目录
 * @returns {Promise<{branches: Array<{name: string, sha: string, isHead: boolean, ahead: number|null, behind: number|null}>, tags: Array<{name: string, sha: string}>}>}
 */
export async function listBranches(cwd) {
  const out = await runGit(cwd, 'for-each-ref', [
    '--format=%(refname:short)%09%(objectname)%09%(HEAD)%09%(upstream:short)%09%(refname)',
    'refs/heads',
    'refs/tags'
  ])
  const branches = []
  const tags = []
  for (const line of out.split('\n')) {
    if (line.trim() === '') {
      continue
    }
    const [name, sha, headMark, upstream, fullRef] = line.split('\t')
    if (fullRef === undefined) {
      continue
    }
    if (fullRef.startsWith('refs/tags/')) {
      tags.push({ name, sha })
      continue
    }
    let ahead = null
    let behind = null
    if (upstream !== '') {
      // 有上游：rev-list 左右计数取 ahead/behind（非零退出说明上游不存在，置 null 不中断）
      try {
        const counts = await runGit(cwd, 'rev-list', ['--left-right', '--count', `${upstream}...${name}`])
        const [behindRaw, aheadRaw] = counts.trim().split(/\s+/)
        ahead = Number(aheadRaw)
        behind = Number(behindRaw)
      } catch {
        ahead = null
        behind = null
      }
    }
    branches.push({ name, sha, isHead: headMark === '*', ahead, behind })
  }
  return { branches, tags }
}
