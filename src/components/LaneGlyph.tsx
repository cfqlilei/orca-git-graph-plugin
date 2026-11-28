// CMP-003 LaneGlyph：单行 lane 字形（E-04/D-005 调整后由 SVG 改为定宽 lane 列 + Unicode 制表符）。
// 每 lane 一列 12px 定宽 Box，槽位置字形按 colorIndex 映射语义 Tone 着色，保证跨行像素对齐。
import { Box, Text } from 'orca'
import type { GlyphSlot } from '../logic/lane-layout.mjs'

/** 单 lane 列宽（px）。 */
export const LANE_SLOT_PX = 12

/** colorIndex → 语义 Tone 调色板（宿主 Tone 词汇表共 5 色，E-04 后替代 8 色环）。 */
const TONES = ['accent', 'success', 'warning', 'danger', 'neutral'] as const

/** 调色板长度（面板端色环取模基数）。 */
export const LANE_PALETTE_SIZE = TONES.length

/**
 * 单行 lane 图形。
 * @param props slots buildGlyphLines 输出的槽位数组（null 为空槽）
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
