// lane 拓扑布局纯函数（方案 §6.2.3 上区分支图表格与 lane 拓扑，TC-008）。
// 输入：按拓扑排序（新→旧）的提交序列；输出：每提交 lane 归属与上下行连边、逐行字形槽位。
// 布局规则：分叉（多父提交的额外父）占新高 lane；槽位期待被合并消费后回收，后续落最低空 lane。
// 渲染规则（E-04 后图形层为定宽 lane 列 + Unicode 制表符）：每行每 lane 一槽，
// 节点 ●/○、竖线 │；换 lane 边在子行下方插入肘形线，槽位按「上下左右臂」组合映射制表符。

/** 臂方向位掩码：上/下/左/右。 */
const UP = 1
const DOWN = 2
const LEFT = 4
const RIGHT = 8

/** 臂组合 → 制表符（纵横、四角、丁字、十字）。 */
const ARM_CHARS = {
  [UP | DOWN]: '│',
  [LEFT | RIGHT]: '─',
  [UP | RIGHT]: '╰',
  [UP | LEFT]: '╯',
  [DOWN | RIGHT]: '╭',
  [DOWN | LEFT]: '╮',
  [UP | DOWN | RIGHT]: '├',
  [UP | DOWN | LEFT]: '┤',
  [UP | LEFT | RIGHT]: '┴',
  [DOWN | LEFT | RIGHT]: '┬',
  [UP | DOWN | LEFT | RIGHT]: '┼'
}

/**
 * lane 布局主函数。
 * @param {Array<{sha: string, parents: string[], refs?: string[]}>} commits 拓扑序（新→旧）提交序列
 * @param {{paletteSize?: number}} [opts] paletteSize 色环长度（默认 8）
 * @returns {{items: Array<{sha: string, laneIndex: number, colorIndex: number,
 *   upEdges: Array<{fromSha: string, fromLane: number, dangling: boolean}>,
 *   downEdges: Array<{toSha: string, toLane: number, dangling: boolean}>}>,
 *   laneCount: number, paletteSize: number}}
 */
export function layoutLanes(commits, opts = {}) {
  const paletteSize = opts.paletteSize ?? 8
  const n = commits.length
  const index = new Map(commits.map((commit, i) => [commit.sha, i]))
  const lane = new Array(n)
  // active[slot] = 该槽期待的下一个 sha；null 为空闲槽（合并回收后的最低空 lane 供后续落位）
  const active = []

  /** sha 当前被哪个槽期待（取最低槽）；未被期待返回 -1。 */
  const slotOf = (sha) => {
    for (let s = 0; s < active.length; s++) {
      if (active[s] === sha) {
        return s
      }
    }
    return -1
  }

  for (let i = 0; i < n; i++) {
    const commit = commits[i]
    let k = slotOf(commit.sha)
    if (k < 0) {
      // 分支尖/跨页首行：未被任何槽期待 → 回收的最低空 lane，无则追加新槽
      k = slotOf(null)
      if (k < 0) {
        k = active.length
        active.push(null)
      }
    }
    lane[i] = k
    const parents = commit.parents
    // 额外父（分叉）：已在某槽期待的复用（合并边），否则占新高 lane（方案布局规则）
    for (let p = 1; p < parents.length; p++) {
      if (slotOf(parents[p]) >= 0) {
        continue
      }
      active.push(parents[p])
    }
    // 首父（主干）：已被其他槽期待（交叉场景）则本槽回收，否则续占本槽
    if (parents.length > 0) {
      const first = parents[0]
      let elsewhere = false
      for (let s = 0; s < active.length; s++) {
        if (s !== k && active[s] === first) {
          elsewhere = true
          break
        }
      }
      active[k] = elsewhere ? null : first
    } else {
      // 根提交：无父，槽位回收
      active[k] = null
    }
  }

  // 连边 pass：下行边指向父行（跨页缺失标 dangling，沿用当前 lane 直落），上行边反向收集
  const items = commits.map((commit, i) => ({
    sha: commit.sha,
    laneIndex: lane[i],
    colorIndex: lane[i] % paletteSize,
    upEdges: [],
    downEdges: commit.parents.map((toSha) => {
      const j = index.get(toSha)
      return {
        toSha,
        toLane: j === undefined ? lane[i] : lane[j],
        dangling: j === undefined
      }
    })
  }))
  for (let i = 0; i < n; i++) {
    for (const edge of items[i].downEdges) {
      const j = index.get(edge.toSha)
      if (j !== undefined) {
        items[j].upEdges.push({ fromSha: commits[i].sha, fromLane: lane[i], dangling: false })
      }
    }
  }
  return { items, laneCount: active.length, paletteSize }
}

/**
 * 逐行字形槽位（渲染数据，D-005 调整后 LaneGlyph 的输入）。
 * 提交行：节点槽 ●（WIP 为 ○）+ 上方区域有下行竖直占用的槽 │。
 * 肘形线：子行下方区域内换 lane 的边，按臂组合映射制表符。
 * @param {Array<{sha: string, parents: string[]}>} commits 与布局同序的提交序列
 * @param {ReturnType<typeof layoutLanes>} layout layoutLanes 结果
 * @param {{wipSha?: string}} [opts] wipSha 虚拟工作区节点 sha（渲染 ○）
 * @returns {{lines: Array<{kind: 'commit'|'wip'|'elbow', sha?: string,
 *   slots: Array<{char: string, colorIndex: number} | null>}>, laneCount: number}}
 */
export function buildGlyphLines(commits, layout, opts = {}) {
  const { items, laneCount, paletteSize } = layout
  const index = new Map(commits.map((commit, i) => [commit.sha, i]))
  // 可视边（悬垂边不产生跨行可视段，悬垂标记保留在布局数据）
  const edges = []
  for (let i = 0; i < commits.length; i++) {
    for (const edge of items[i].downEdges) {
      const j = index.get(edge.toSha)
      if (j !== undefined && j > i) {
        edges.push({ from: i, to: j, a: items[i].laneIndex, b: edge.toLane })
      }
    }
  }
  // 区域竖直占用分上下半区（肘形线把区域分成上下两段）：
  // pass 边全程占 lane（上下皆有）；换 lane 边起始 lane 只占上半区（节点到肘形线），
  // 目标 lane 在起始区域只占下半区（肘形线到区域底），后续区域全程占用直到父行。
  const occAbove = Array.from({ length: commits.length }, () => new Set())
  const occBelow = Array.from({ length: commits.length }, () => new Set())
  for (const e of edges) {
    if (e.a === e.b) {
      for (let r = e.from; r < e.to; r++) {
        occAbove[r].add(e.a)
        occBelow[r].add(e.b)
      }
    } else {
      occAbove[e.from].add(e.a)
      occBelow[e.from].add(e.b)
      for (let r = e.from + 1; r < e.to; r++) {
        occAbove[r].add(e.b)
        occBelow[r].add(e.b)
      }
    }
  }
  // 区域 r 的臂掩码：上下半区给 U/D 臂，换 lane 边叠加水平臂与角臂
  const regionArms = occAbove.map((above, r) => {
    const arms = new Map()
    for (const laneIndex of above) {
      arms.set(laneIndex, (arms.get(laneIndex) ?? 0) | UP)
    }
    for (const laneIndex of occBelow[r]) {
      arms.set(laneIndex, (arms.get(laneIndex) ?? 0) | DOWN)
    }
    for (const e of edges) {
      if (e.from !== r || e.a === e.b) {
        continue
      }
      const add = (laneIndex, mask) => arms.set(laneIndex, (arms.get(laneIndex) ?? 0) | mask)
      add(e.a, UP | (e.b > e.a ? RIGHT : LEFT))
      const lo = Math.min(e.a, e.b)
      const hi = Math.max(e.a, e.b)
      for (let m = lo + 1; m < hi; m++) {
        add(m, LEFT | RIGHT)
      }
      add(e.b, DOWN | (e.b > e.a ? LEFT : RIGHT))
    }
    return arms
  })

  const lines = []
  for (let r = 0; r < commits.length; r++) {
    // 提交行：节点槽 + 上一区域下半区占用的槽画 │（穿过或到达本行）
    const nodeLane = items[r].laneIndex
    const isWip = commits[r].sha === opts.wipSha
    const rowSlots = new Array(laneCount).fill(null)
    if (r > 0) {
      for (const laneIndex of occBelow[r - 1]) {
        if (laneIndex !== nodeLane) {
          rowSlots[laneIndex] = { char: '│', colorIndex: laneIndex % paletteSize }
        }
      }
    }
    rowSlots[nodeLane] = { char: isWip ? '○' : '●', colorIndex: items[r].colorIndex }
    lines.push({ kind: isWip ? 'wip' : 'commit', sha: commits[r].sha, slots: rowSlots })
    // 肘形线：本区域内存在换 lane 边才插入
    if (hasShift(edges, r)) {
      const elbowSlots = new Array(laneCount).fill(null)
      for (const [laneIndex, mask] of regionArms[r]) {
        elbowSlots[laneIndex] = { char: ARM_CHARS[mask], colorIndex: laneIndex % paletteSize }
      }
      lines.push({ kind: 'elbow', slots: elbowSlots })
    }
  }
  return { lines, laneCount }
}

/** 区域 r 内是否存在换 lane 边。 */
function hasShift(edges, r) {
  return edges.some((e) => e.from === r && e.a !== e.b)
}
