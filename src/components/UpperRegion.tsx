// CMP-011 UpperRegion: the upper region's shell — title row (collapse toggle + "Commit history ·
// {repo}") wrapping the commit table. Revamp 2 (REQ-006/007, D-001): the region takes a fixed 75%
// share of the main area with a single vertical scroll; the height-tier cycle is gone (no drag
// events in declarative panels, user ruling 1C). Mirrors LowerRegion's collapse pattern; both
// persist through the panel's layout atoms.
// minHeight={0} (A-001/D-004): a flex column item's automatic minimum is its content height, so a
// table taller than the share pushed the region past 75% and squeezed the lower region off screen.
// The panel root and main-area boxes zero their minimum too — one survivor on the chain regrows
// the panel — and the inner scroll box then scrolls inside the share instead.
import { Box, IconButton, Row, Text } from 'orca'
import type { OrcaNode } from 'orca'
import { stringsFor } from '../i18n.mjs'

/** UpperRegion props. */
export interface UpperRegionProps {
  /** Host UI language (resolved by the panel; components never read env). */
  locale: string
  /** Repository directory name (null with no repository selected → placeholder in the title). */
  repoName: string | null
  /** Upper-region collapsed state (remembered via atom persist, REQ-007). */
  collapsed: boolean
  onToggleCollapsed: () => void
  /** Fill the main area when the lower region is collapsed (the sibling's share frees up). */
  grow?: boolean
  /** Table (or empty/error state) rendered inside the shell. */
  children?: OrcaNode
}

/**
 * Upper-region shell: title row + 75% scrollable content area.
 */
export function UpperRegion(props: UpperRegionProps) {
  const t = stringsFor(props.locale)
  const title = t.ui.upperRegionTitle.replace('{repo}', props.repoName ?? '–')
  return (
    <Box
      direction="column"
      gap="sm"
      grow={props.grow}
      height={props.collapsed ? undefined : '75%'}
      minHeight={0}
    >
      <Row gap="xs" align="center">
        <IconButton
          icon={props.collapsed ? 'expand' : 'collapse'}
          label={props.collapsed ? t.ui.upperExpandLabel : t.ui.upperCollapseLabel}
          tooltip={props.collapsed ? t.ui.upperExpandLabel : t.ui.upperCollapseLabel}
          variant="ghost"
          disabled={false}
          onPress={props.onToggleCollapsed}
        />
        <Text size="xs" weight="semibold">{title}</Text>
      </Row>
      {props.collapsed ? null : (
        <Box direction="column" gap="none" grow scroll="y">
          {props.children}
        </Box>
      )}
    </Box>
  )
}
