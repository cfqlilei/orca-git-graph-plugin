// CMP-003 LaneGlyph: single-row lane glyph — solid Box line segments + Text node glyphs.
// Full-height verticals pass through rows seamlessly (the old box-drawing Text glyphs left
// font-metric gaps between rows); elbow rows compose the tier's upper/lower vertical bands + half
// slot horizontal stubs from the arm mask (elbowTopPx + linePx + elbowBottomPx = 24 row px).
// DP-07 acceptance kept the geometry; DP-08 D-203 (REQ-002, option A) switches the node dot back
// to a Text glyph — the host Box background is a 10–14% washed surface tint (F-202), dim in dark
// themes, while Text tone maps to solid theme-adaptive colors (F-203). Plain commits render '●',
// merge/fork junctions '◎', the WIP hollow node '○' (warning); arms stay Box segments so the
// verticals still tile across rows. Geometry (slot width, line thickness, elbow bands) is a single
// source: ./logic/lane-layout.mjs laneTierGeometry, passed in as the geo prop.
import { Box, Text } from 'orca'
import type { GlyphSlot, LaneTierGeometry } from '../logic/lane-layout.mjs'
import { ARM_DOWN, ARM_LEFT, ARM_RIGHT, ARM_UP, LANE_ROW_PX, NODE_ARM_PX, NODE_DOT_BOX_PX } from '../logic/lane-layout.mjs'

/** colorIndex → semantic Tone palette (the host Tone vocabulary has 5 colors; replaces the
 *  8-color wheel after E-04). Distinction order (DP-20261129-09 REQ-002): lane0 green, lane1
 *  yellow, lane2 red, lane3 accent, lane4 gray, wrapping afterwards. accent sits at the 4th slot
 *  on purpose: it maps to the theme primary (near-white in dark themes, near-black in light), so
 *  it is not a stable lane color and must never lead the wheel. */
const TONES = ['success', 'warning', 'danger', 'accent', 'neutral'] as const

/** Resolved tone name for a colorIndex. */
type LaneTone = (typeof TONES)[number]

/** Palette length (modulo base for the panel-side color wheel). */
export const LANE_PALETTE_SIZE = TONES.length

/** Resolved tone name for a neutral-dimmed slot. */
type DimmedTone = LaneTone | 'neutral'

/** Resolve the Tone for a slot. */
function toneOf(slot: GlyphSlot): LaneTone {
  return TONES[slot.colorIndex % TONES.length]
}

/** Node-class glyph chars (discriminates the geometric node branch from the line branch). */
const NODE_CHARS = new Set(['●', '◎', '○'])

/**
 * Line segment carrying the lane tone. The host Box background tone is a 10–14% surface wash
 * (F-202) while node dots use a solid Text tone, so a fill-only segment read as a dim gray line
 * beside a saturated dot. Every visible segment therefore adds the border tone as well: accent,
 * warning, danger and neutral borders map to solid theme colours, success maps to a 25% mix (the
 * remaining host ceiling until the solid-stroke Box issue lands). The host Box is border-box, so
 * the segment keeps its exact width×height and the rows keep tiling. A hidden segment keeps a
 * transparent fill and takes no border — a border there would paint a hollow outline.
 */
function LineBox(props: { width: number; height: number; visible: boolean; tone: DimmedTone }) {
  if (!props.visible) {
    return <Box width={props.width} height={props.height} background="none" shrink={false} />
  }
  return (
    <Box
      width={props.width}
      height={props.height}
      background={props.tone}
      border={props.tone}
      shrink={false}
    />
  )
}

/**
 * Node glyph row (REQ-003, DP-07; D-203 option A; DP-20261129-11 continuity): upper arm
 * linePx×NODE_ARM_PX Box + dot Text glyph + lower arm Box stacked in a zero-gap column. The glyph
 * keeps the solid Text tone (F-203), but a text-xs line box is 16px — taller than the arm budget —
 * so the glyph is anchored in a NODE_DOT_BOX_PX band and overflows it symmetrically: the arms then
 * reach into the glyph ink instead of stopping 4px short, and the lane reads as one continuous
 * line through every commit row. Plain commits render '●' (lane tone), merge/fork junctions '◎'
 * (lane tone), the WIP hollow node '○' (warning hue; neutral when dimmed). A missing arm renders
 * its segment transparent so the 24px row geometry never collapses.
 */
function NodeGlyph(props: { slot: GlyphSlot; tone: DimmedTone; dimmed: boolean; geo: LaneTierGeometry }) {
  const { slot, tone, dimmed, geo } = props
  const up = ((slot.mask ?? 0) & ARM_UP) !== 0
  const down = ((slot.mask ?? 0) & ARM_DOWN) !== 0
  const glyphTone: DimmedTone = slot.char === '○' ? (dimmed ? 'neutral' : 'warning') : tone
  return (
    <Box direction="column" align="center" shrink={false}>
      <LineBox width={geo.linePx} height={NODE_ARM_PX} visible={up} tone={tone} />
      {/* Fixed-height band: the 16px Text line box overflows it (overflow stays visible), which is
          what makes the arms and the glyph ink meet. No width here — a fixed 3px width would let
          the host's `[&>*]:min-w-0` squeeze the glyph and lose its horizontal centring */}
      <Box direction="column" align="center" justify="center" height={NODE_DOT_BOX_PX} shrink={false}>
        <Text size="xs" tone={glyphTone}>{slot.char}</Text>
      </Box>
      <LineBox width={geo.linePx} height={NODE_ARM_PX} visible={down} tone={tone} />
    </Box>
  )
}

/**
 * One slot's content: a node slot renders the three-segment geometric column, a mask-bearing
 * line slot renders solid Box segments (verticals full height when no horizontal arm exists;
 * otherwise upper/lower bands around a two-stub horizontal row). With dimExceptLane set, every
 * non-target lane renders neutral (refs highlight lanes emphasis, REQ-003 revamp 2).
 */
function LaneSlot(props: { slot: GlyphSlot; laneIndex: number; geo: LaneTierGeometry; dimExceptLane?: number }) {
  const { slot, geo } = props
  const dimmed = props.dimExceptLane !== undefined && props.laneIndex !== props.dimExceptLane
  const tone: DimmedTone = dimmed ? 'neutral' : toneOf(slot)
  if (NODE_CHARS.has(slot.char)) {
    return <NodeGlyph slot={slot} tone={tone} dimmed={dimmed} geo={geo} />
  }
  const mask = slot.mask ?? 0
  const up = (mask & ARM_UP) !== 0
  const down = (mask & ARM_DOWN) !== 0
  const left = (mask & ARM_LEFT) !== 0
  const right = (mask & ARM_RIGHT) !== 0
  if (!left && !right) {
    // Pure vertical: one full-height solid segment — adjacent rows' verticals tile without gaps
    return <LineBox width={geo.linePx} height={LANE_ROW_PX} visible tone={tone} />
  }
  // Corner / tee / cross: [upper band][horizontal stub row][lower band], tier bands sum to 24px
  return (
    <Box direction="column" align="center" shrink={false}>
      <LineBox width={geo.linePx} height={geo.elbowTopPx} visible={up} tone={tone} />
      <Box direction="row" height={geo.linePx} shrink={false}>
        <LineBox width={geo.halfSlotPx} height={geo.linePx} visible={left} tone={tone} />
        <LineBox width={geo.halfSlotPx} height={geo.linePx} visible={right} tone={tone} />
      </Box>
      <LineBox width={geo.linePx} height={geo.elbowBottomPx} visible={down} tone={tone} />
    </Box>
  )
}

/**
 * Single-row lane glyph.
 * @param props slots slot array from buildGlyphLines (null = empty slot); geo tier geometry from
 *   laneTierGeometry (slot width, line thickness, elbow bands); dimExceptLane when set renders
 *   every lane but the target neutral (refs highlight, REQ-003 revamp 2)
 */
export function LaneGlyph(props: {
  slots: Array<GlyphSlot | null>
  geo: LaneTierGeometry
  dimExceptLane?: number
}) {
  return (
    <Box direction="row" align="center" shrink={false}>
      {props.slots.map((slot, index) => (
        <Box
          key={index}
          width={props.geo.slotPx}
          height={LANE_ROW_PX}
          align="center"
          justify="center"
          shrink={false}
        >
          {slot ? <LaneSlot slot={slot} laneIndex={index} geo={props.geo} dimExceptLane={props.dimExceptLane} /> : null}
        </Box>
      ))}
    </Box>
  )
}
