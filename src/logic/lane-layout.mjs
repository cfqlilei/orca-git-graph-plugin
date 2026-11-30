// Lane topology layout pure functions (plan §6.2.3 upper branch-graph table and lane topology,
// TC-008). Input: commits in topological order (new→old); output: per-commit lane assignment and
// up/down edges, plus per-row glyph slots.
// Layout rules: a fork (the extra parents of a multi-parent commit) takes a fresh high lane; a
// slot whose expectation is consumed by a merge is recycled, later commits take the lowest free
// lane. Rendering rules (after E-04 the glyph layer is a fixed-width lane column + Unicode
// box-drawing characters): one slot per lane per row, nodes ●/○ plus the junction ring ◎ for
// merges and fork points (REQ-006 table redesign), vertical │; a lane-shifting edge carries its
// horizontal arms on the source commit row's middle line (the scene turns them into the target
// lane with a quarter arc), so the row count always equals the commit count.

/** Arm direction bitmasks: up/down/left/right (the scene mirrors the same bits locally). */
export const ARM_UP = 1
export const ARM_DOWN = 2
export const ARM_LEFT = 4
export const ARM_RIGHT = 8

// ---- Lane glyph geometry, single source (REQ-014 / D-002): the lane density tiers change the
// slot width only (11 ↔ 16); the stroke stays the host-spec 1px, so the table carries no
// line-width field. The panel stores the tier (layout.laneTier) and the SVG scene derives every
// segment from slotPx. ----

/**
 * Lane density tiers: slot width (px). Index = the persisted laneTier; the double press on the
 * graph column header cycles through them.
 */
export const LANE_TIERS = [{ slotPx: 11 }, { slotPx: 16 }]

/** Row height (px; mirrors the table's fixed row height). */
export const LANE_ROW_PX = 24

/**
 * Geometry of one lane density tier; the tier index wraps modulo the table length so a stale,
 * negative or NaN persisted value still lands on a legal tier (NaN → tier 0).
 * @param {number} tier persisted tier index
 * @returns {{slotPx: number, halfSlotPx: number}} slot width and half-slot width
 */
export function laneTierGeometry(tier) {
  const safe = Number.isFinite(tier) ? tier : 0
  const entry = LANE_TIERS[((safe % LANE_TIERS.length) + LANE_TIERS.length) % LANE_TIERS.length]
  return {
    slotPx: entry.slotPx,
    halfSlotPx: entry.slotPx / 2
  }
}

// ---- Node-row geometry (REQ-003, DP-07; DP-08 D-203; DP-20261129-11): the node slot is arm Box
// + Text glyph + arm Box. The glyph keeps the solid Text tone (F-203), but its 16px text-xs line
// box must not push the arms apart: the glyph sits in a fixed NODE_DOT_BOX_PX band and overflows it
// symmetrically, so the arms reach into the ink and the vertical reads as one continuous line.
// NODE_ARM_PX*2 + NODE_DOT_BOX_PX === LANE_ROW_PX keeps the 24px row exact. ----

/** Node upper/lower vertical arm height (px); a missing arm renders its segment transparent. */
export const NODE_ARM_PX = 9

/** Glyph band height (px) occupied in the row layout; the Text line box overflows it by design. */
export const NODE_DOT_BOX_PX = 6

/**
 * Cross-page layout seed: what the previous page still expects. `active` holds, per slot, the sha
 * (or null) that page was waiting for; `upEdges` are the child edges that leave it; `laneCount` is
 * its width floor. A paged window re-lays out every page from scratch, so without the seed the
 * first commit of a page lands on the lowest free lane and the branch changes lane and color.
 * @typedef {{active: Array<string | null>,
 *   upEdges: Array<{fromSha: string, fromLane: number, toSha: string}>, laneCount: number}} LaneSeed
 */

/**
 * Lane layout main function.
 * @param {Array<{sha: string, parents: string[], refs?: string[]}>} commits commit sequence in topological order (new→old)
 * @param {{paletteSize?: number, seed?: LaneSeed}} [opts] paletteSize color-wheel length
 *   (default 8); seed carries the previous page's expectations across a page boundary
 * @returns {{items: Array<{sha: string, laneIndex: number, colorIndex: number,
 *   upEdges: Array<{fromSha: string, fromLane: number, dangling: boolean}>,
 *   downEdges: Array<{toSha: string, toLane: number, dangling: boolean}>}>,
 *   laneCount: number, paletteSize: number, endActive: Array<string|null>}}
 */
export function layoutLanes(commits, opts = {}) {
  const paletteSize = opts.paletteSize ?? 8
  const seed = opts.seed ?? null
  const n = commits.length
  const index = new Map(commits.map((commit, i) => [commit.sha, i]))
  const lane = new Array(n)
  // active[slot] = the next sha that slot expects; null is a free slot (after a merge recycle the
  // lowest free lane serves later placement). A cross-page seed pre-fills the slots the previous
  // page was still waiting for, so page-first commits continue on their lane (and color).
  const active = seed === null ? [] : seed.active.slice()
  // Widest lane set this page ever carried; the returned laneCount floors at the seed's own width
  // so the graph column never shrinks while paging older.
  let maxLanes = active.length

  /** Which slot currently expects this sha (lowest slot); -1 when not expected. */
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
      // Branch tip / first row of a page: expected by no slot → the lowest recycled free lane,
      // or append a new slot when none is free
      k = slotOf(null)
      if (k < 0) {
        k = active.length
        active.push(null)
      }
    }
    lane[i] = k
    const parents = commit.parents
    // Extra parents (fork): reuse a slot that already expects it (merge edge), else take a fresh
    // high lane (plan layout rule)
    for (let p = 1; p < parents.length; p++) {
      if (slotOf(parents[p]) >= 0) {
        continue
      }
      active.push(parents[p])
    }
    maxLanes = Math.max(maxLanes, active.length)
    // First parent (mainline): if another slot already expects it (crossing case) this slot
    // recycles, else it keeps expecting on this slot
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
      // Root commit: no parents, the slot recycles
      active[k] = null
    }
  }

  // Edge pass: down edges point at parent rows (missing across pages are marked dangling and
  // keep dropping in the current lane), up edges are collected in reverse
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
  // Seed pass: child edges that left the previous page point into this page. They keep the
  // child's lane and stay dangling (no cross-row segment below the page top).
  if (seed !== null) {
    for (const edge of seed.upEdges) {
      const j = index.get(edge.toSha)
      if (j !== undefined) {
        items[j].upEdges.push({ fromSha: edge.fromSha, fromLane: edge.fromLane, dangling: true })
      }
    }
  }
  return {
    items,
    laneCount: Math.max(maxLanes, seed?.laneCount ?? 0),
    paletteSize,
    endActive: active.slice()
  }
}

/**
 * Export the cross-page seed a finished page layout hands to the next page: the slots it still
 * waits for (in slot order), the child edges that leave it, and its width floor.
 * @param {ReturnType<typeof layoutLanes>} layout finished page layout
 * @returns {LaneSeed}
 */
export function layoutSeed(layout) {
  const upEdges = []
  for (const item of layout.items) {
    for (const edge of item.downEdges) {
      if (edge.dangling) {
        upEdges.push({ fromSha: item.sha, fromLane: item.laneIndex, toSha: edge.toSha })
      }
    }
  }
  return { active: layout.endActive.slice(), upEdges, laneCount: layout.laneCount }
}

/**
 * Per-row glyph slots (render data, the LaneGlyph input after the D-005 change).
 * One row per commit: a node slot ● (○ for WIP, ◎ for merge/fork) with its vertical arms plus any
 * cross-lane side arm, and a │ slot for every lane with vertical occupancy below the row. A
 * lane-shifting edge lands its horizontal arms on the source commit row itself; the scene turns
 * the target end down with a quarter arc, so no drawing-only row is ever inserted.
 * @param {Array<{sha: string, parents: string[]}>} commits commit sequence in the same order as the layout
 * @param {ReturnType<typeof layoutLanes>} layout layoutLanes result
 * @param {{wipSha?: string}} [opts] wipSha virtual working-tree node sha (rendered ○)
 * @returns {{lines: Array<{kind: 'commit'|'wip', sha?: string,
 *   slots: Array<{char: string, colorIndex: number} | null>}>, laneCount: number}}
 */
export function buildGlyphLines(commits, layout, opts = {}) {
  const { items, laneCount, paletteSize } = layout
  const index = new Map(commits.map((commit, i) => [commit.sha, i]))
  // Visible edges (dangling edges produce no cross-row visual segment; the dangling flag stays in
  // the layout data)
  const edges = []
  for (let i = 0; i < commits.length; i++) {
    for (const edge of items[i].downEdges) {
      const j = index.get(edge.toSha)
      if (j !== undefined && j > i) {
        edges.push({ from: i, to: j, a: items[i].laneIndex, b: edge.toLane })
      }
    }
  }
  // Lower-half occupancy per region (the band from row r down to row r+1): a pass edge holds its
  // lane for every region it spans; a lane-shifting edge holds its target lane from the source row
  // down to the parent row (the scene turns into it with a quarter arc). Each commit row reads
  // occBelow[r - 1] as the incoming vertical and occBelow[r] as the outgoing one.
  const occBelow = Array.from({ length: commits.length }, () => new Set())
  for (const e of edges) {
    occBelow[e.from].add(e.b)
    for (let r = e.from + 1; r < e.to; r++) {
      occBelow[r].add(e.b)
    }
  }
  // Seeded up edges (child rows on the previous page) enter at the page top: the parent's lane is
  // already assigned here, so every region above the parent row carries it and the page opens with
  // a continuing vertical instead of a floating node.
  const seededThrough = Array.from({ length: commits.length }, () => new Set())
  for (let i = 0; i < commits.length; i++) {
    for (const edge of items[i].upEdges) {
      if (!edge.dangling) {
        continue
      }
      for (let r = 0; r < i; r++) {
        seededThrough[r].add(items[i].laneIndex)
      }
    }
  }
  for (let r = 0; r < commits.length; r++) {
    for (const laneIndex of seededThrough[r]) {
      occBelow[r].add(laneIndex)
    }
  }
  // Cross-lane arms grouped by source commit row: the source lane gets one side arm, every middle
  // lane the straight-through pair, the target lane the other side arm.
  const shiftArms = Array.from({ length: commits.length }, () => new Map())
  for (const e of edges) {
    if (e.a === e.b) {
      continue
    }
    const add = (laneIndex, mask) => shiftArms[e.from].set(laneIndex, (shiftArms[e.from].get(laneIndex) ?? 0) | mask)
    add(e.a, e.b > e.a ? ARM_RIGHT : ARM_LEFT)
    for (let m = Math.min(e.a, e.b) + 1; m < Math.max(e.a, e.b); m++) {
      add(m, ARM_LEFT | ARM_RIGHT)
    }
    add(e.b, e.b > e.a ? ARM_LEFT : ARM_RIGHT)
  }

  const lines = []
  for (let r = 0; r < commits.length; r++) {
    // Commit row: node slot + │ for slots occupied in the lower half of the previous region
    // (passing through or arriving at this row)
    const nodeLane = items[r].laneIndex
    const isWip = commits[r].sha === opts.wipSha
    const rowSlots = new Array(laneCount).fill(null)
    if (r > 0) {
      for (const laneIndex of occBelow[r - 1]) {
        if (laneIndex !== nodeLane) {
          // Pass-through vertical: a full-height solid Box segment (mask UP|DOWN drives the renderer)
          rowSlots[laneIndex] = { char: '│', colorIndex: laneIndex % paletteSize, mask: ARM_UP | ARM_DOWN }
        }
      }
    } else {
      // Page top: seeded lanes enter from above and drop past this row
      for (const laneIndex of seededThrough[0]) {
        if (laneIndex !== nodeLane) {
          rowSlots[laneIndex] = { char: '│', colorIndex: laneIndex % paletteSize, mask: ARM_UP | ARM_DOWN }
        }
      }
    }
    // Node class (REQ-006): merges (≥2 parents) and fork points (≥2 in-page children) render the
    // ring '◎', plain commits the dot '●', the WIP virtual node the hollow '○' (WIP wins first).
    // Geometry (REQ-003, DP-07): the node slot carries up/down arm bits plus any cross-lane side
    // arm (a missing arm renders its Box segment transparent), and its colorIndex derives from the
    // lane slot like every line slot — one color source per lane (REQ-004).
    const isJunction = commits[r].parents.length >= 2 || items[r].upEdges.length >= 2
    const nodeChar = isWip ? '○' : isJunction ? '◎' : '●'
    // Cross-page arms: an off-page child feeds the node's up arm, an off-page parent the down arm
    // (a half stub at the page edge marks that the branch continues outside this page).
    const seededUp = items[r].upEdges.some((edge) => edge.dangling)
    const danglingDown = items[r].downEdges.some((edge) => edge.dangling)
    const nodeArms =
      ((r > 0 && occBelow[r - 1].has(nodeLane)) || seededUp ? ARM_UP : 0) |
      (occBelow[r].has(nodeLane) || danglingDown ? ARM_DOWN : 0)
    rowSlots[nodeLane] = { char: nodeChar, colorIndex: nodeLane % paletteSize, mask: nodeArms }
    // Cross-lane arms of this row land on the commit row itself: the node slot merges its side
    // arm, every other touched lane becomes a horizontal line slot (the scene draws the arc)
    for (const [laneIndex, mask] of shiftArms[r]) {
      const slot = rowSlots[laneIndex]
      rowSlots[laneIndex] =
        slot === null
          ? { char: '│', colorIndex: laneIndex % paletteSize, mask }
          : { ...slot, mask: (slot.mask ?? 0) | mask }
    }
    lines.push({ kind: isWip ? 'wip' : 'commit', sha: commits[r].sha, slots: rowSlots })
  }
  return { lines, laneCount }
}

/**
 * Lane index of a sha inside a layout (refs highlight → lane emphasis, revamp 2 REQ-003).
 * @param {ReturnType<typeof layoutLanes>} layout layoutLanes result
 * @param {string} sha target commit sha (the WIP virtual sha included)
 * @returns {number | null} lane index; null when the sha is not in the layout (no highlight, no dim)
 */
export function laneOfSha(layout, sha) {
  for (const item of layout.items) {
    if (item.sha === sha) {
      return item.laneIndex
    }
  }
  return null
}
