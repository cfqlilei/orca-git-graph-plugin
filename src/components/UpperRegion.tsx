// CMP-011 UpperRegion: the upper region's shell — title row (collapse toggle + "Commit history ·
// {repo}" + height-tier cycle button) wrapping the commit table (revamp plan §6.2.3, REQ-007/008).
// Mirrors LowerRegion's collapse pattern; both persist through the panel's layout atoms.
import { Box, Button, IconButton, Row, Text } from 'orca'
import type { OrcaNode } from 'orca'
import { stringsFor } from '../i18n.mjs'

/** Height tiers: sm 320px / md 480px / lg unlimited. */
export type UpperHeightTier = 'sm' | 'md' | 'lg'

/** Tier → content-container maxHeight (undefined = unlimited). */
export const UPPER_HEIGHT_PX: Record<UpperHeightTier, number | undefined> = {
  sm: 320,
  md: 480,
  lg: undefined
}

/** Tier cycle order (sm → md → lg → sm). */
const TIER_ORDER: UpperHeightTier[] = ['sm', 'md', 'lg']

/** Next tier in the cycle order. */
export function nextTier(tier: UpperHeightTier): UpperHeightTier {
  return TIER_ORDER[(TIER_ORDER.indexOf(tier) + 1) % TIER_ORDER.length]
}

/** UpperRegion props. */
export interface UpperRegionProps {
  /** Host UI language (resolved by the panel; components never read env). */
  locale: string
  /** Repository directory name (null with no repository selected → placeholder in the title). */
  repoName: string | null
  /** Upper-region collapsed state (remembered via atom persist, REQ-007). */
  collapsed: boolean
  onToggleCollapsed: () => void
  /** Content height tier (remembered via atom persist, REQ-008). */
  heightTier: UpperHeightTier
  onCycleHeight: () => void
  /** Table (or empty/error state) rendered inside the shell. */
  children?: OrcaNode
}

/**
 * Upper-region shell: title row + height-capped content area.
 */
export function UpperRegion(props: UpperRegionProps) {
  const t = stringsFor(props.locale)
  const title = t.ui.upperRegionTitle.replace('{repo}', props.repoName ?? '–')
  const maxHeight = UPPER_HEIGHT_PX[props.heightTier]
  return (
    <Box direction="column" gap="sm">
      <Row gap="xs" align="center">
        <IconButton
          icon={props.collapsed ? 'expand' : 'collapse'}
          label={props.collapsed ? t.ui.upperExpandLabel : t.ui.upperCollapseLabel}
          tooltip={props.collapsed ? t.ui.upperExpandLabel : t.ui.upperCollapseLabel}
          variant="ghost"
          disabled={false}
          onPress={props.onToggleCollapsed}
        />
        <Text size="sm" weight="semibold">{title}</Text>
        <Button variant="outline" size="xs" disabled={false} onPress={props.onCycleHeight}>
          {`${t.ui.upperHeightLabel} ${props.heightTier}`}
        </Button>
      </Row>
      {props.collapsed ? null : (
        <Box direction="column" gap="none" grow maxHeight={maxHeight} scroll="y">
          {props.children}
        </Box>
      )}
    </Box>
  )
}
