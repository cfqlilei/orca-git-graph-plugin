// CMP-003 LaneGlyph: single-row lane glyph rendered as solid Box segments (table redesign REQ-006).
// Full-height 2px verticals pass through rows seamlessly (the old box-drawing Text glyphs left
// font-metric gaps between rows); elbow rows compose 10/12px vertical bands + half-slot
// horizontal stubs from the arm mask (10 + 2 + 12 = 24 row px).
// Acceptance fixes (DP-20261129-07): nodes are geometric too — three stacked segments (upper arm
// 2×8 + dot 8×8 + lower arm 2×8 = 24px zero gap, REQ-003), solid dots for plain commits, rings
// for merge/fork junctions and the WIP hollow node (border warning), and the palette order is
// accent → warning → danger → success → neutral (REQ-004). Geometry constants live in
// ./logic/lane-layout.mjs (node --test covers the relations directly).
import { Box } from 'orca'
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
  NODE_DOT_PX,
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
 * Geometric node row (REQ-003, DP-07): upper arm 2×8 + dot 8×8 + lower arm 2×8 stacked in a
 * zero-gap column — the verticals tile straight through the dot. Plain commits render a solid
 * dot (radius full + background tone); merge/fork junctions and the WIP hollow node a ring
 * (radius full + border tone, transparent fill; WIP keeps its warning hue). A missing arm
 * renders its segment transparent so the 24px row geometry never collapses.
 */
function NodeGlyph(props: { slot: GlyphSlot; tone: DimmedTone; dimmed: boolean }) {
  const { slot, tone, dimmed } = props
  const up = ((slot.mask ?? 0) & ARM_UP) !== 0
  const down = ((slot.mask ?? 0) & ARM_DOWN) !== 0
  const solid = slot.char === '●'
  const ringTone: DimmedTone = slot.char === '○' ? (dimmed ? 'neutral' : 'warning') : tone
  return (
    <Box direction="column" align="center" shrink={false}>
      <Box width={VERT_W_PX} height={NODE_ARM_PX} background={up ? tone : 'none'} shrink={false} />
      {solid ? (
        <Box width={NODE_DOT_PX} height={NODE_DOT_PX} radius="full" background={tone} shrink={false} />
      ) : (
        <Box width={NODE_DOT_PX} height={NODE_DOT_PX} radius="full" border={ringTone} shrink={false} />
      )}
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
