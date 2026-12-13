import { LANE_PALETTE_SIZE, REF_COLOR_INDEX, UPSTREAM_COLOR_INDEX } from '../graph/palette.mjs'

export const LANE_SLOT_PX = 11
export const LANE_ROW_PX = 24

export function layoutLanes(commits, { paletteSize = LANE_PALETTE_SIZE, seed, headSha, upstreamSha, mainlineSha } = {}) {
  let active = seed?.active ?? (mainlineSha ? [{ reservedFor: mainlineSha }] : [])
  let nextColor = seed?.nextColor ?? 0
  let laneCount = seed?.laneCount ?? 0

  function refColor(sha) {
    if (sha === headSha || sha === 'WIP') return REF_COLOR_INDEX
    if (sha === upstreamSha) return UPSTREAM_COLOR_INDEX
    return null
  }

  function takeColor() {
    const color = nextColor
    nextColor = (nextColor + 1) % paletteSize
    return color
  }

  const items = commits.map(({ sha, parents }) => {
    const input = active
    const reservedFor = input[0]?.reservedFor
    const startsMainline = reservedFor !== undefined && reservedFor === (sha === 'WIP' ? parents[0] : sha)
    const existing = input.findIndex(lane => lane.sha === sha)
    const laneIndex = startsMainline ? 0 : existing < 0 ? input.length : existing
    const incomingColor = input[existing]?.colorIndex
    const colorIndex = parents.length
      ? refColor(sha) ?? incomingColor ?? takeColor()
      : incomingColor ?? REF_COLOR_INDEX

    const output = input.filter((lane, i) => lane.sha !== sha && !(startsMainline && i === 0))
    if (parents.length) {
      output.splice(laneIndex, 0, { sha: parents[0], colorIndex })
      for (let i = 1; i < parents.length; i++) {
        output.push({ sha: parents[i], colorIndex: refColor(parents[i]) ?? takeColor() })
      }
    }
    active = output
    laneCount = Math.max(laneCount, input.length, output.length, laneIndex + 1)
    return { sha, laneIndex, colorIndex, input, output }
  })

  return { items, laneCount, seed: { active, nextColor, laneCount } }
}

export function layoutSeed(layout) {
  return layout.seed
}

export function buildGlyphLines(commits, layout, { wipSha, headSha } = {}) {
  const lines = layout.items.map((item, index) => ({
    ...item,
    kind: item.sha === wipSha ? 'wip' : 'commit',
    isHead: item.sha === headSha,
    parentCount: commits[index].parents.length,
    laneCount: layout.laneCount
  }))
  return { lines, laneCount: layout.laneCount }
}
