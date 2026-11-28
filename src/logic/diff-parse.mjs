// unified diff 解析纯函数（方案 §6.2.3 下区变更区与内嵌 diff，TC-011 支撑）。
// 输入为 worker commit.diff 返回的 hunk 正文行（含 +/-/空格 前缀）与 hunk 头起算行号，输出：
// - parseHunkHeader：@@ 头的旧/新行号区间
// - alignHunkLines：side-by-side 行对（del 块与 add 块按序 zip 对齐，余量单侧成行）
// - flattenHunkLines：inline 行流（unified 顺序：先 del 块后 add 块）
// 模式切换仅重排：两种输出共享同一行源，切换不重取数据。

/**
 * 解析 hunk 头：@@ -oldStart[,oldCount] +newStart[,newCount] @@ 上下文。
 * @param {string} header hunk 头整行
 * @returns {{oldStart: number, oldCount: number, newStart: number, newCount: number} | null} 非法返回 null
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
 * 单行分类：剥离 +/-/空格 前缀。
 * @param {string} line hunk 正文行
 * @returns {{type: 'ctx'|'del'|'add'|'note', text: string}} note 为 '\ No newline' 类标记行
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
  // ctx 前缀为单个空格（无前缀的脏行按 ctx 容错）
  return { type: 'ctx', text: line.startsWith(' ') ? line.slice(1) : line }
}

/**
 * 行流分段：ctx 单行段 + del/add 变化块段。
 * @param {string[]} lines hunk 正文行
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
    // 变化块：连续 del 行 + 紧随连续 add 行（zip 对齐的输入）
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
 * side-by-side 行对：ctx 行双列同文；变化块 del[i]×add[i] zip，双侧均有为 mod，
 * 仅旧侧为 del，仅新侧为 add；行号按各自侧推进，缺失侧为 null。
 * @param {string[]} lines hunk 正文行
 * @param {{oldStart?: number, newStart?: number}} [opts] 起算行号（取自 hunk 头；缺省 1）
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
 * inline 行流：unified 顺序（del 块在前 add 块在后），每行带存在侧的行号。
 * @param {string[]} lines hunk 正文行
 * @param {{oldStart?: number, newStart?: number}} [opts] 起算行号（取自 hunk 头；缺省 1）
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
