// CMP-003 LaneGlyph: single-row lane glyph rendered as solid Box segments (table redesign REQ-006).
// Full-height 2px verticals pass through rows seamlessly (the old box-drawing Text glyphs left
// font-metric gaps between rows); elbow rows compose 10/12px vertical bands + half-slot
// horizontal stubs from the arm mask (10 + 2 + 12 = 24 row px); nodes stay tinted Text glyphs —
// ● plain, ◎ merge/fork junction, ○ WIP (F-16: node on the line). Geometry constants live in
// ./logic/lane-layout.mjs (node --test covers the relations directly).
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
  VERT_W_PX
} from '../logic/lane-layout.mjs'

/** One-sided horizontal stub width (half slot, px). */
const HALF_SLOT = LANE_SLOT_PX / 2

/** colorIndex → semantic Tone palette (the host Tone vocabulary has 5 colors; replaces the
 *  8-color wheel after E-04). */
const TONES = ['accent', 'success', 'warning', 'danger', 'neutral'] as const

/** Resolved tone name for a colorIndex. */
type LaneTone = (typeof TONES)[number]

/** Palette length (modulo base for the panel-side color wheel). */
export const LANE_PALETTE_SIZE = TONES.length

/** Resolve the Tone for a slot. */
function toneOf(slot: GlyphSlot): LaneTone {
  return TONES[slot.colorIndex % TONES.length]
}

/**
 * One slot's content: a mask-bearing slot renders solid Box segments (verticals full height when
 * no horizontal arm exists; otherwise upper/lower bands around a two-stub horizontal row), a slot
 * without a mask is a node glyph. With dimExceptLane set, every non-target lane renders neutral
 * (refs highlight lanes emphasis, REQ-003 revamp 2).
 */
function LaneSlot(props: { slot: GlyphSlot; laneIndex: number; dimExceptLane?: number }) {
  const slot = props.slot
  const dimmed = props.dimExceptLane !== undefined && props.laneIndex !== props.dimExceptLane
  const tone = dimmed ? 'neutral' : toneOf(slot)
  if (slot.mask === undefined) {
    // Node glyph (● plain / ◎ merge-fork junction / ○ WIP): tinted Text, the row's own lane content
    return <Text size="xs" tone={tone}>{slot.char}</Text>
  }
  const up = (slot.mask & ARM_UP) !== 0
  const down = (slot.mask & ARM_DOWN) !== 0
  const left = (slot.mask & ARM_LEFT) !== 0
  const right = (slot.mask & ARM_RIGHT) !== 0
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
