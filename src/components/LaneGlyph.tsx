// CMP-003 LaneGlyph: single-row lane glyph — solid Box line segments + Text node glyphs.
// Full-height 2px verticals pass through rows seamlessly (the old box-drawing Text glyphs left
// font-metric gaps between rows); elbow rows compose 10/12px vertical bands + half-slot
// horizontal stubs from the arm mask (10 + 2 + 12 = 24 row px).
// DP-07 acceptance kept the geometry; DP-08 D-203 (REQ-002, option A) switches the node dot back
// to a Text glyph — the host Box background is a 10–14% washed surface tint (F-202), dim in dark
// themes, while Text tone maps to solid theme-adaptive colors (F-203). Plain commits render '●',
// merge/fork junctions '◎', the WIP hollow node '○' (warning); arms stay Box segments so the
// verticals still tile across rows. Geometry constants live in ./logic/lane-layout.mjs.
import { Box, Text } from 'orca'
import type { GlyphSlot } from '../logic/lane-layout.mjs'
import {
  ARM_DOWN,
  ARM_LEFT,
  ARM_RIGHT,
  ARM_UP,
  ELBOW_BOTTOM_PX,
  ELBOW_TOP_PX,
  HORZ_H_PX,
  LANE_ROW_PX,
  LANE_SLOT_PX,
  NODE_ARM_PX,
  VERT_W_PX
} from '../logic/lane-layout.mjs'

/** One-sided horizontal stub width (half slot, px). */
const HALF_SLOT = LANE_SLOT_PX / 2

/** colorIndex → semantic Tone palette (the host Tone vocabulary has 5 colors; replaces the
 *  8-color wheel after E-04). High-distinction order (REQ-004, DP-07): lane0 blue, lane1 yellow,
 *  lane2 red, lane3 green, lane4 gray, wrapping afterwards. */
const TONES = ['accent', 'warning', 'danger', 'success', 'neutral'] as const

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
 * Node glyph row (REQ-003, DP-07; D-203 option A): upper arm 2×8 Box + dot Text glyph + lower
 * arm 2×8 Box stacked in a zero-gap column — the verticals tile straight through the glyph slot.
 * Plain commits render '●' (lane tone), merge/fork junctions '◎' (lane tone), the WIP hollow
 * node '○' (warning hue; neutral when dimmed). Text tone is solid and theme-adaptive (F-203);
 * the glyph is independent, no cross-row continuity requirement. A missing arm renders its
 * segment transparent so the 24px row geometry never collapses.
 */
function NodeGlyph(props: { slot: GlyphSlot; tone: DimmedTone; dimmed: boolean }) {
  const { slot, tone, dimmed } = props
  const up = ((slot.mask ?? 0) & ARM_UP) !== 0
  const down = ((slot.mask ?? 0) & ARM_DOWN) !== 0
  const glyphTone: DimmedTone = slot.char === '○' ? (dimmed ? 'neutral' : 'warning') : tone
  return (
    <Box direction="column" align="center" shrink={false}>
      <Box width={VERT_W_PX} height={NODE_ARM_PX} background={up ? tone : 'none'} shrink={false} />
      <Text size="xs" tone={glyphTone}>{slot.char}</Text>
      <Box width={VERT_W_PX} height={NODE_ARM_PX} background={down ? tone : 'none'} shrink={false} />
    </Box>
  )
}

/**
 * One slot's content: a node slot renders the three-segment geometric column, a mask-bearing
 * line slot renders solid Box segments (verticals full height when no horizontal arm exists;
 * otherwise upper/lower bands around a two-stub horizontal row). With dimExceptLane set, every
 * non-target lane renders neutral (refs highlight lanes emphasis, REQ-003 revamp 2).
 */
function LaneSlot(props: { slot: GlyphSlot; laneIndex: number; dimExceptLane?: number }) {
  const slot = props.slot
  const dimmed = props.dimExceptLane !== undefined && props.laneIndex !== props.dimExceptLane
  const tone: DimmedTone = dimmed ? 'neutral' : toneOf(slot)
  if (NODE_CHARS.has(slot.char)) {
    return <NodeGlyph slot={slot} tone={tone} dimmed={dimmed} />
  }
  const mask = slot.mask ?? 0
  const up = (mask & ARM_UP) !== 0
  const down = (mask & ARM_DOWN) !== 0
  const left = (mask & ARM_LEFT) !== 0
  const right = (mask & ARM_RIGHT) !== 0
  if (!left && !right) {
    // Pure vertical: one full-height solid Box — adjacent rows' verticals tile without gaps
    return <Box width={VERT_W_PX} height={LANE_ROW_PX} background={tone} shrink={false} />
  }
  // Corner / tee / cross: [upper band][horizontal stub row][lower band], 10 + 2 + 12 = 24px
  return (
    <Box direction="column" align="center" shrink={false}>
      <Box width={VERT_W_PX} height={ELBOW_TOP_PX} background={up ? tone : 'none'} shrink={false} />
      <Box direction="row" height={HORZ_H_PX} shrink={false}>
        <Box width={HALF_SLOT} height={HORZ_H_PX} background={left ? tone : 'none'} shrink={false} />
        <Box width={HALF_SLOT} height={HORZ_H_PX} background={right ? tone : 'none'} shrink={false} />
      </Box>
      <Box width={VERT_W_PX} height={ELBOW_BOTTOM_PX} background={down ? tone : 'none'} shrink={false} />
    </Box>
  )
}

/**
 * Single-row lane glyph.
 * @param props slots slot array from buildGlyphLines (null = empty slot); dimExceptLane when set
 *   renders every lane but the target neutral (refs highlight, REQ-003 revamp 2)
 */
export function LaneGlyph(props: { slots: Array<GlyphSlot | null>; dimExceptLane?: number }) {
  return (
    <Box direction="row" align="center" shrink={false}>
      {props.slots.map((slot, index) => (
        <Box key={index} width={LANE_SLOT_PX} height={LANE_ROW_PX} align="center" justify="center" shrink={false}>
          {slot ? <LaneSlot slot={slot} laneIndex={index} dimExceptLane={props.dimExceptLane} /> : null}
        </Box>
      ))}
    </Box>
  )
}
