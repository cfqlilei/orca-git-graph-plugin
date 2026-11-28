// Unified-diff parsing pure functions (plan §6.2.3 lower change region and inline diff, TC-011
// support). Input is the hunk body lines returned by worker commit.diff (with +/-/space prefixes)
// plus the hunk header start line numbers; output:
// - parseHunkHeader: old/new line-number ranges of the @@ header
// - alignHunkLines: side-by-side row pairs (del and add blocks zipped in order, the remainder
//   becomes single-sided rows)
// - flattenHunkLines: inline row stream (unified order: del block before add block)
// Mode switching only reflows: both outputs share the same row source, switching never refetches.

/**
 * Parse the hunk header: @@ -oldStart[,oldCount] +newStart[,newCount] @@ context.
 * @param {string} header the whole hunk header line
 * @returns {{oldStart: number, oldCount: number, newStart: number, newCount: number} | null} null when malformed
 */
export function parseHunkHeader(header) {
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(header)
  if (!match) {
    return null
  }
  return {
    oldStart: Number(match[1]),
    oldCount: match[2] === undefined ? 1 : Number(match[2]),
    newStart: Number(match[3]),
    newCount: match[4] === undefined ? 1 : Number(match[4])
  }
}

/**
 * Classify one line: strip the +/-/space prefix.
 * @param {string} line hunk body line
 * @returns {{type: 'ctx'|'del'|'add'|'note', text: string}} note is a '\ No newline' style marker line
 */
function classifyLine(line) {
  if (line.startsWith('\\')) {
    return { type: 'note', text: line }
  }
  if (line.startsWith('-')) {
    return { type: 'del', text: line.slice(1) }
  }
  if (line.startsWith('+')) {
    return { type: 'add', text: line.slice(1) }
  }
  // ctx prefix is a single space (dirty lines without a prefix are tolerated as ctx)
  return { type: 'ctx', text: line.startsWith(' ') ? line.slice(1) : line }
}

/**
 * Segment the row stream: single-line ctx segments + del/add change-block segments.
 * @param {string[]} lines hunk body lines
 * @returns {Array<{kind: 'ctx', item: string} | {kind: 'block', dels: string[], adds: string[]}>}
 */
function segmentLines(lines) {
  const segments = []
  let i = 0
  while (i < lines.length) {
    const { type } = classifyLine(lines[i])
    if (type === 'note') {
      i += 1
      continue
    }
    if (type === 'ctx') {
      segments.push({ kind: 'ctx', item: lines[i] })
      i += 1
      continue
    }
    // Change block: consecutive del lines followed by consecutive add lines (input for zip alignment)
    const dels = []
    const adds = []
    while (i < lines.length) {
      const current = classifyLine(lines[i])
      if (current.type === 'del') {
        dels.push(lines[i])
      } else if (current.type === 'add') {
        adds.push(lines[i])
      } else {
        break
      }
      i += 1
    }
    segments.push({ kind: 'block', dels, adds })
  }
  return segments
}

/**
 * Side-by-side row pairs: ctx lines repeat the same text on both sides; in a change block
 * del[i]×add[i] zip — both sides present is mod, old-only is del, new-only is add; line numbers
 * advance per side, the missing side is null.
 * @param {string[]} lines hunk body lines
 * @param {{oldStart?: number, newStart?: number}} [opts] start line numbers (from the hunk header; default 1)
 * @returns {Array<{kind: 'ctx'|'mod'|'del'|'add', oldLine: number|null, newLine: number|null, oldText: string|null, newText: string|null}>}
 */
export function alignHunkLines(lines, opts = {}) {
  const rows = []
  let oldNo = opts.oldStart ?? 1
  let newNo = opts.newStart ?? 1
  for (const segment of segmentLines(lines)) {
    if (segment.kind === 'ctx') {
      const { text } = classifyLine(segment.item)
      rows.push({ kind: 'ctx', oldLine: oldNo, newLine: newNo, oldText: text, newText: text })
      oldNo += 1
      newNo += 1
    } else {
      const width = Math.max(segment.dels.length, segment.adds.length)
      for (let j = 0; j < width; j += 1) {
        const delText = segment.dels[j] === undefined ? null : classifyLine(segment.dels[j]).text
        const addText = segment.adds[j] === undefined ? null : classifyLine(segment.adds[j]).text
        const hasOld = delText !== null
        const hasNew = addText !== null
        rows.push({
          kind: hasOld && hasNew ? 'mod' : hasOld ? 'del' : 'add',
          oldLine: hasOld ? oldNo : null,
          newLine: hasNew ? newNo : null,
          oldText: delText,
          newText: addText
        })
        if (hasOld) {
          oldNo += 1
        }
        if (hasNew) {
          newNo += 1
        }
      }
    }
  }
  return rows
}

/**
 * Inline row stream: unified order (del block first, add block after), each row carrying the line
 * number of its present side.
 * @param {string[]} lines hunk body lines
 * @param {{oldStart?: number, newStart?: number}} [opts] start line numbers (from the hunk header; default 1)
 * @returns {Array<{kind: 'ctx'|'del'|'add', oldLine: number|null, newLine: number|null, text: string}>}
 */
export function flattenHunkLines(lines, opts = {}) {
  const rows = []
  let oldNo = opts.oldStart ?? 1
  let newNo = opts.newStart ?? 1
  for (const segment of segmentLines(lines)) {
    if (segment.kind === 'ctx') {
      const { text } = classifyLine(segment.item)
      rows.push({ kind: 'ctx', oldLine: oldNo, newLine: newNo, text })
      oldNo += 1
      newNo += 1
    } else {
      for (const line of segment.dels) {
        rows.push({ kind: 'del', oldLine: oldNo, newLine: null, text: classifyLine(line).text })
        oldNo += 1
      }
      for (const line of segment.adds) {
        rows.push({ kind: 'add', oldLine: null, newLine: newNo, text: classifyLine(line).text })
        newNo += 1
      }
    }
  }
  return rows
}
