// CMP-003 LaneGlyph: single-row lane glyph (after the E-04/D-005 change, SVG became a fixed-width
// lane column of Unicode box-drawing characters). One 12px fixed-width Box per lane; slot glyphs
// are tinted by semantic Tone mapped from colorIndex, keeping pixel alignment across rows.
import { Box, Text } from 'orca'
import type { GlyphSlot } from '../logic/lane-layout.mjs'

/** Single lane column width (px). */
export const LANE_SLOT_PX = 12

/** colorIndex → semantic Tone palette (the host Tone vocabulary has 5 colors; replaces the
 * 8-color wheel after E-04). */
const TONES = ['accent', 'success', 'warning', 'danger', 'neutral'] as const

/** Palette length (modulo base for the panel-side color wheel). */
export const LANE_PALETTE_SIZE = TONES.length

/**
 * Single-row lane glyph.
 * @param props slots slot array from buildGlyphLines (null = empty slot)
 */
export function LaneGlyph(props: { slots: Array<GlyphSlot | null> }) {
  return (
    <Box direction="row" align="center" shrink={false}>
      {props.slots.map((slot, index) => (
        <Box key={index} width={LANE_SLOT_PX} align="center" justify="center" shrink={false}>
          {slot ? (
            <Text size="xs" tone={TONES[slot.colorIndex % TONES.length]}>
              {slot.char}
            </Text>
          ) : null}
        </Box>
      ))}
    </Box>
  )
}
