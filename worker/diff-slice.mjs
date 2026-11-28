// commit.diff hunk 分片（方案 §6.3.3 分页协议与消息预算，TC-013 分片部分）。
// 提交用 show --unified=3，WIP 用 diff --unified=3；首次返回 ≤3 hunk 或 ≤48KB 先到为准，
// cursor 为已取 hunk 下标，续取从下一 hunk 开始；单 hunk 超预算时截断正文并置 truncated。
import { runGit } from './run-git.mjs'

/** 单次返回最大 hunk 数。 */
const MAX_HUNKS = 3
/** 单次返回字节预算。 */
const MAX_BYTES = 48 * 1024

/**
 * 将 unified diff 文本解析为 hunk 列表。
 * @param {string} diff 原始 diff 文本
 * @returns {Array<{header: string, lines: string[]}>}
 */
export function parseHunks(diff) {
  const hunks = []
  let current = null
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@')) {
      current = { header: line, lines: [] }
      hunks.push(current)
      continue
    }
    if (current && (line.startsWith('+') || line.startsWith('-') || line.startsWith(' ') || line.startsWith('\\'))) {
      current.lines.push(line)
    }
  }
  return hunks
}

/**
 * commit.diff：单文件 diff 的 hunk 分片。
 * @param {string} cwd 仓库工作目录
 * @param {string} sha 提交 sha；'WIP' 取工作区 diff
 * @param {string} path 文件路径
 * @param {number} [cursor] 续取游标（已取 hunk 数）
 * @returns {Promise<{hunks: Array<{header: string, lines: string[]}>, hasMore: boolean, cursor: number|null, truncated: boolean}>}
 */
export async function sliceCommitDiff(cwd, sha, path, cursor = 0) {
  const isWip = sha === 'WIP'
  const out = await runGit(cwd, isWip ? 'diff' : 'show', [
    '--unified=3',
    '--format=',
    ...(isWip ? [] : [sha]),
    '--',
    path
  ])
  const all = parseHunks(out)
  const start = Math.min(Math.max(cursor, 0), all.length)
  const hunks = []
  let used = 0
  let truncated = false
  for (let i = start; i < all.length; i += 1) {
    const hunk = all[i]
    const size = Buffer.byteLength(`${hunk.header}\n${hunk.lines.join('\n')}`, 'utf8')
    if (hunks.length > 0 && (hunks.length >= MAX_HUNKS || used + size > MAX_BYTES)) {
      break
    }
    if (hunks.length === 0 && size > MAX_BYTES) {
      // 首个 hunk 即超预算：截断正文行，置 truncated（不静默吞掉、也不无限放大）
      const kept = []
      let budget = MAX_BYTES - Buffer.byteLength(`${hunk.header}\n`, 'utf8')
      for (const line of hunk.lines) {
        const lineSize = Buffer.byteLength(`${line}\n`, 'utf8')
        if (budget < lineSize) {
          break
        }
        budget -= lineSize
        kept.push(line)
      }
      hunks.push({ header: hunk.header, lines: kept })
      truncated = true
      break
    }
    hunks.push(hunk)
    used += size
  }
  const consumed = start + hunks.length
  // truncated 时该文件分片不完整，游标停在当前位置（不提供跨 hunk 内部续取）
  const hasMore = !truncated && consumed < all.length
  return { hunks, hasMore, cursor: hasMore ? consumed : null, truncated }
}
