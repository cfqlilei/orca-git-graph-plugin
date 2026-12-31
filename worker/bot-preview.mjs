// 64 KiB 只限制请求输入。返回值按 1 MiB 计量，为对象字段预留 128 字节。
const LIMIT = 1024 * 1024 - 128

/** 依宿主 UTF-8 计量规则按完整码点截断，避免拆开代理对。 */
function pack(patch) {
  let bytes = 0
  let end = 0
  for (const char of patch) {
    const point = char.codePointAt(0)
    bytes += point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4
    if (bytes > LIMIT) return { kind: 'text', patch: patch.slice(0, end), truncated: true }
    end += char.length
  }
  return { kind: 'text', patch, truncated: false }
}

/** 在两侧向前找最近的相同行，限制大段替换时的搜索成本。 */
function nextMatch(left, right, i, j) {
  const oldLines = new Map()
  const newLines = new Map()
  for (let k = 0; k < 64; k++) {
    const a = left[i + k]
    const b = right[j + k]
    if (a === undefined && b === undefined) break
    if (a !== undefined) oldLines.set(a, i + k)
    if (b !== undefined) newLines.set(b, j + k)
    if (newLines.has(a)) return [i + k, newLines.get(a)]
    if (oldLines.has(b)) return [oldLines.get(b), j + k]
  }
  return [Math.min(i + 64, left.length), Math.min(j + 64, right.length)]
}

/** 省略未变行，保留双方行号、增删方向和末尾换行差异。 */
export function botPreview({ kind, originalContent, modifiedContent }) {
  if (kind === 'binary') return { kind }
  const left = originalContent.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const right = modifiedContent.match(/[^\n]*\n|[^\n]+$/g) ?? []
  let patch = ''
  let i = 0
  let j = 0
  while (i < left.length || j < right.length) {
    if (left[i] === right[j]) {
      i++
      j++
      continue
    }
    const [endI, endJ] = nextMatch(left, right, i, j)
    patch += `@@ -${i + 1},${endI - i} +${j + 1},${endJ - j} @@\n`
    while (i < endI && patch.length <= LIMIT) patch += '-' + left[i++]
    if (!patch.endsWith('\n')) patch += ' ∅↵\n'
    while (j < endJ && patch.length <= LIMIT) patch += '+' + right[j++]
    if (!patch.endsWith('\n')) patch += ' ∅↵\n'
    if (patch.length > LIMIT) break
  }
  return pack(patch)
}
