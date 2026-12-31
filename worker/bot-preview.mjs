// 64 KiB The 64 KiB limit applies to requests. Reserve 128 bytes of the 1 MiB response budget for fields.
const LIMIT = 1024 * 1024 - 128

/** Match host UTF-8 accounting and truncate at code point boundaries to preserve surrogate pairs. */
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

/** Bound the search for the nearest matching lines on both sides of a large replacement. */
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

/** Skip unchanged lines, preserving both line numbers, change direction and final newline differences. */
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
