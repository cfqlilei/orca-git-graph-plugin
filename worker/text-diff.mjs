// Unified-diff hunks built from the two sides of one file (P4: the host `git.diff` returns the
// original and modified contents; the worker only turns them into the hunk shape the panel draws).
// Pure functions: no git, no fs (TC-004).

/** Context lines kept on each side of a change block, matching the host diff's default. */
export const CONTEXT_LINES = 3

/**
 * Split text into lines without trailing empty element ('' and 'a\n' → ['a']; 'a' → ['a']).
 * @param {string} text file content
 * @returns {string[]}
 */
function linesOf(text) {
  if (text === '') {
    return []
  }
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') {
    lines.pop()
  }
  return lines
}

/**
 * Longest-common-subsequence edit script: one `{kind, text}` entry per line of either side, in
 * order ('ctx' both sides, 'del' original only, 'add' modified only).
 * @param {string[]} left original lines
 * @param {string[]} right modified lines
 * @returns {Array<{kind: 'ctx'|'del'|'add', text: string}>}
 */
function editScript(left, right) {
  // LCS table walked backwards from the end; O(n·m) memory is bounded by the host diff budget.
  const rows = left.length + 1
  const cols = right.length + 1
  const table = Array.from({ length: rows }, () => new Uint32Array(cols))
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i][j] = left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const script = []
  let i = 0
  let j = 0
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      script.push({ kind: 'ctx', text: left[i] })
      i += 1
      j += 1
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      script.push({ kind: 'del', text: left[i] })
      i += 1
    } else {
      script.push({ kind: 'add', text: right[j] })
      j += 1
    }
  }
  while (i < left.length) {
    script.push({ kind: 'del', text: left[i] })
    i += 1
  }
  while (j < right.length) {
    script.push({ kind: 'add', text: right[j] })
    j += 1
  }
  return script
}

/**
 * Group the edit script into hunks with ≤CONTEXT_LINES context, merging change blocks whose
 * separating context fits between them (git's own rule).
 * @param {Array<{kind: string, text: string}>} script edit script
 * @returns {Array<{start: number, end: number}>} slices of `script`, change blocks at their core
 */
function hunkRanges(script) {
  const ranges = []
  for (let index = 0; index < script.length; index += 1) {
    if (script[index].kind === 'ctx') {
      continue
    }
    const start = Math.max(0, index - CONTEXT_LINES)
    let end = index
    // Extend over the change block, then over up to 2×CONTEXT_LINES context before a further change
    while (end + 1 < script.length) {
      const next = script[end + 1]
      if (next.kind !== 'ctx') {
        end += 1
        continue
      }
      // Context run: keep it whole when a change block follows within the merge window
      let runEnd = end
      while (runEnd + 1 < script.length && script[runEnd + 1].kind === 'ctx') {
        runEnd += 1
      }
      if (runEnd + 1 < script.length && runEnd - end + 1 <= CONTEXT_LINES * 2) {
        end = runEnd
        continue
      }
      end = Math.min(script.length - 1, end + CONTEXT_LINES)
      break
    }
    const last = ranges[ranges.length - 1]
    if (last && start <= last.end) {
      last.end = Math.max(last.end, end)
    } else {
      ranges.push({ start, end })
    }
    index = end
  }
  return ranges
}

/**
 * Build unified hunks (git `@@` headers + prefixed body lines) from two file sides.
 * @param {string} original original file content
 * @param {string} modified modified file content
 * @returns {Array<{header: string, lines: string[]}>} empty when both sides match
 */
export function diffText(original, modified) {
  const left = linesOf(original)
  const right = linesOf(modified)
  const script = editScript(left, right)
  // Line-number prefix sums: lines consumed by each side before a script index
  const oldBefore = new Array(script.length + 1).fill(0)
  const newBefore = new Array(script.length + 1).fill(0)
  for (let index = 0; index < script.length; index += 1) {
    oldBefore[index + 1] = oldBefore[index] + (script[index].kind === 'ctx' || script[index].kind === 'del' ? 1 : 0)
    newBefore[index + 1] = newBefore[index] + (script[index].kind === 'ctx' || script[index].kind === 'add' ? 1 : 0)
  }
  const hunks = []
  for (const range of hunkRanges(script)) {
    const body = script.slice(range.start, range.end + 1)
    const oldCount = oldBefore[range.end + 1] - oldBefore[range.start]
    const newCount = newBefore[range.end + 1] - newBefore[range.start]
    // git prints a count only when it differs from 1 and names the first line as 0 for an empty side
    const oldStart = oldCount === 0 ? oldBefore[range.start] : oldBefore[range.start] + 1
    const newStart = newCount === 0 ? newBefore[range.start] : newBefore[range.start] + 1
    const header = `@@ -${formatRange(oldStart, oldCount)} +${formatRange(newStart, newCount)} @@`
    const lines = body.map((entry) => `${entry.kind === 'ctx' ? ' ' : entry.kind === 'del' ? '-' : '+'}${entry.text}`)
    hunks.push({ header, lines })
  }
  return hunks
}

/** One `start[,count]` half of a hunk header. */
function formatRange(start, count) {
  return count === 1 ? String(start) : `${start},${count}`
}
