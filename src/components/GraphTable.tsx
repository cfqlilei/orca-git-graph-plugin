// CMP-002 GraphTable: the upper region's seven-column commit table (datetime/refs/graph/message/author/changes/SHA).
// E-04/D-006 adjustment: component panels have no DOM/SVG or scroll-position feedback → the graph
// column is a fixed-width lane glyph column, rendered page-wide + a Load-more button for paging
// (the host Table component takes scalar cells only and cannot carry the graph column, so this view is custom-drawn).
import { Badge, Box, Button, EmptyState, Row, Spinner, Text } from 'orca'
import type { CommitRow } from '../protocol'
import { stringsFor } from '../i18n.mjs'
import type { Strings } from '../i18n.mjs'
import type { GlyphLine } from '../logic/lane-layout.mjs'
import { LANE_SLOT_PX, LaneGlyph } from './LaneGlyph'

/** Base fixed column widths (px): datetime/refs/message/author/changes/SHA; the graph column scales with lane count. */
const COL_DATETIME = 92
const COL_REFS = 150
const COL_MESSAGE = 240
const COL_AUTHOR = 96
const COL_CHANGES = 76
const COL_SHA = 72

/** Column-width presets (the host panel has no drag events, so drag-resizing becomes presets, D-009; remembered via atom persist). */
export type WidthPreset = 'compact' | 'normal' | 'wide'

/** Preset → scale factor. */
export const WIDTH_PRESETS: Record<WidthPreset, number> = {
  compact: 0.85,
  normal: 1,
  wide: 1.25
}

/** Per-column minimum width (px; the compact preset is the floor, matching the original min-width constraint). */
export const MIN_COL_PX = 48

/** Base width × preset scale, rounded and clamped to the minimum width. */
export function scalePx(base: number, scale: number): number {
  return Math.max(MIN_COL_PX, Math.round(base * scale))
}

/** Row view model: one shape for commit rows and the WIP virtual row. */
export interface TableRowVM {
  kind: 'commit' | 'wip'
  sha: string
  /** Displayed as MM-DD HH:mm; empty on the WIP row. */
  datetime: string
  /** Raw refs decoration ('HEAD -> x' / remotes / 'tag: x'). */
  refs: string[]
  message: string
  author: string
  files: number
  add: number
  mod: number
  del: number
  /** Whether this is the HEAD commit row (marked by the left bar). */
  isHead: boolean
  /** Commits ahead of upstream (null without an upstream). */
  ahead: number | null
  /** Commits behind upstream. */
  behind: number | null
}

/** GraphTable props. */
export interface GraphTableProps {
  /** Host UI language (resolved by the panel; components never read env). */
  locale: string
  /** Glyph line sequence (commit/wip/elbow interleaved). */
  lines: GlyphLine[]
  /** sha → row view model. */
  rowsBySha: Map<string, TableRowVM>
  /** Graph-column lane count (drives the column width). */
  laneCount: number
  /** Currently selected row sha. */
  selectedSha: string | null
  /** Branch locate-highlight row sha. */
  highlightSha: string | null
  /** Row selection (linked to the lower region, recorded state in P4). */
  onRowSelect: (sha: string) => void
  /** SHA press (host has no clipboard; reveals the full SHA instead, E-05). */
  onShaPress: (sha: string) => void
  /** Column-width preset scale factor (1 is the normal preset). */
  widthScale: number
  /** Initial load in progress. */
  loading: boolean
  /** No commits (empty repo/branch or no search results). */
  empty: boolean
  /** Empty-state title/description (distinct copy for no-search-results vs empty repo). */
  emptyTitle: string
  emptyDesc: string
  /** Older commits remain (next page). */
  hasMore: boolean
  /** Newer commits exist (previous page, paged window browsing). */
  hasNewer: boolean
  /** Page fetch in progress. */
  loadingMore: boolean
  /** Load one page older. */
  onLoadMore: () => void
  /** Load one page newer. */
  onLoadNewer: () => void
}

/** Single ref badge view. */
interface RefBadgeVM {
  label: string
  tone: 'accent' | 'neutral' | 'success' | 'warning'
}

/**
 * Refs decoration classification: local branch accent / remote neutral / tag success / HEAD warning.
 * The worker already expands 'HEAD -> x' into the whole plus the branch name; the bare branch name
 * duplicating the arrow form is skipped here.
 */
export function classifyRefs(refs: string[], t: Strings): RefBadgeVM[] {
  const arrowBranch = refs.find((ref) => ref.startsWith('HEAD -> '))?.slice(8)
  const out: RefBadgeVM[] = []
  for (const ref of refs) {
    if (ref.startsWith('tag: ')) {
      out.push({ label: ref.slice(5), tone: 'success' })
    } else if (ref.startsWith('HEAD -> ')) {
      out.push({ label: ref.slice(8), tone: 'accent' })
      out.push({ label: t.ui.headBadge, tone: 'warning' })
    } else if (ref === 'HEAD') {
      out.push({ label: t.ui.headBadge, tone: 'warning' })
    } else if (ref === arrowBranch) {
      continue
    } else if (ref.includes('/')) {
      out.push({ label: ref, tone: 'neutral' })
    } else {
      out.push({ label: ref, tone: 'accent' })
    }
  }
  return out
}

/** Strict ISO time → short 'MM-DD HH:mm' display. */
export function formatDatetime(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : iso
}

/** CommitRow → row view model (ahead/behind filled by the caller). */
export function commitToVM(commit: CommitRow): TableRowVM {
  return {
    kind: 'commit',
    sha: commit.sha,
    datetime: formatDatetime(commit.date),
    refs: commit.refs,
    message: commit.message,
    author: commit.author,
    files: commit.files,
    add: commit.add,
    mod: commit.mod,
    del: commit.del,
    isHead: false,
    ahead: null,
    behind: null
  }
}

/** Mini changes bar: the files count + a three-segment added/modified/deleted ratio bar. */
function ChangesBar(props: { files: number; add: number; mod: number; del: number }) {
  const { files, add, mod, del } = props
  const max = Math.max(add, mod, del, 1)
  const seg = (n: number, tone: 'success' | 'warning' | 'danger') =>
    n > 0 ? (
      <Box key={tone} width={Math.max(2, Math.round((n / max) * 30))} height={4} radius="full" background={tone} shrink={false} />
    ) : null
  return (
    <Box direction="row" align="center" gap="xs" shrink={false}>
      <Text size="xs" muted>
        {files}
      </Text>
      <Box direction="row" align="center" gap="none" shrink={false}>
        {seg(add, 'success')}
        {seg(mod, 'warning')}
        {seg(del, 'danger')}
      </Box>
    </Box>
  )
}

/** ahead/behind badge pair (follows the current branch row and the WIP row). */
function AheadBehind(props: { ahead: number | null; behind: number | null; t: Strings }) {
  const { ahead, behind, t } = props
  return (
    <Box direction="row" align="center" gap="xs" shrink={false}>
      {ahead !== null && ahead > 0 ? <Badge tone="accent">{`${t.ui.aheadPrefix}${ahead}`}</Badge> : null}
      {behind !== null && behind > 0 ? <Badge tone="neutral">{`${t.ui.behindPrefix}${behind}`}</Badge> : null}
    </Box>
  )
}

/**
 * Seven-column commit table: header + glyph line sequence + load-more.
 */
export function GraphTable(props: GraphTableProps) {
  const t = stringsFor(props.locale)
  // Effective column widths after preset scaling (every column goes through colW so preset switches stay table-wide consistent)
  const colW = (base: number): number => scalePx(base, props.widthScale)
  const graphWidth = props.laneCount * LANE_SLOT_PX + 8
  if (props.loading) {
    return (
      <Row gap="xs" align="center">
        <Spinner label={t.ui.loading} />
        <Text muted size="xs">
          {t.ui.loading}
        </Text>
      </Row>
    )
  }
  if (props.empty) {
    return (
      <EmptyState
        icon="branch"
        title={props.emptyTitle}
        description={props.emptyDesc}
      />
    )
  }
  const header = (
    <Box direction="row" align="center" height={24} background="muted" shrink={false}>
      <Box width={2} height={24} shrink={false} />
      <Box direction="row" align="center" paddingX="sm" shrink={false}>
        <Box width={colW(COL_DATETIME)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.datetime}</Text>
        </Box>
        <Box width={colW(COL_REFS)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.refs}</Text>
        </Box>
        <Box width={graphWidth} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.graph}</Text>
        </Box>
        <Box width={colW(COL_MESSAGE)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.message}</Text>
        </Box>
        <Box width={colW(COL_AUTHOR)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.author}</Text>
        </Box>
        <Box width={colW(COL_CHANGES)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.changes}</Text>
        </Box>
      </Box>
      <Box direction="row" align="center" paddingX="sm" shrink={false}>
        <Box width={colW(COL_SHA)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.sha}</Text>
        </Box>
      </Box>
    </Box>
  )
  return (
    <Box direction="column" gap="none" scroll="x" grow>
      {header}
      {props.lines.map((line, index) => {
        if (line.kind === 'elbow') {
          // Elbow line: non-interactive, same column widths as commit rows (including Button padding alignment)
          return (
            <Box key={`elbow-${index}`} direction="row" align="center" height={24} shrink={false}>
              <Box width={2} height={24} shrink={false} />
              <Box direction="row" align="center" paddingX="sm" shrink={false}>
                <Box width={colW(COL_DATETIME)} shrink={false} />
                <Box width={colW(COL_REFS)} shrink={false} />
                <Box width={graphWidth} shrink={false}>
                  <LaneGlyph slots={line.slots} />
                </Box>
              </Box>
            </Box>
          )
        }
        const row = props.rowsBySha.get(line.sha ?? '')
        if (!row) {
          return null
        }
        const selected = props.selectedSha === row.sha
        const highlighted = props.highlightSha === row.sha
        const badges = classifyRefs(row.refs, t)
        return (
          <Box
            key={row.sha}
            direction="row"
            align="center"
            height={24}
            background={selected ? 'accent' : highlighted ? 'warning' : 'none'}
            shrink={false}
          >
            {/* Left bar marker for the HEAD row */}
            <Box width={2} height={24} background={row.isHead ? 'accent' : 'none'} shrink={false} />
            {/* Row body: pure Box column layout (E-07: Button takes text-only children, whole-row press is impossible, so selection happens via the short SHA) */}
            <Box direction="row" align="center" gap="none" paddingX="sm" shrink={false}>
              <Box width={colW(COL_DATETIME)} shrink={false}>
                <Text size="xs" muted>{row.datetime || '–'}</Text>
              </Box>
              <Box width={colW(COL_REFS)} direction="row" align="center" gap="xs" shrink={false}>
                {row.kind === 'wip' ? <Badge tone="warning">{t.ui.wipBadge}</Badge> : null}
                {badges.slice(0, 2).map((badge, i) => (
                  <Badge key={`${badge.label}-${i}`} tone={badge.tone}>
                    {badge.label}
                  </Badge>
                ))}
                <AheadBehind ahead={row.ahead} behind={row.behind} t={t} />
              </Box>
              <Box width={graphWidth} shrink={false}>
                <LaneGlyph slots={line.slots} />
              </Box>
              <Box width={colW(COL_MESSAGE)} shrink={false}>
                <Text size="xs" weight={row.isHead ? 'semibold' : 'regular'} truncate>{row.message}</Text>
              </Box>
              <Box width={colW(COL_AUTHOR)} shrink={false}>
                <Text size="xs" muted truncate>{row.author}</Text>
              </Box>
              <Box width={colW(COL_CHANGES)} shrink={false}>
                <ChangesBar files={row.files} add={row.add} mod={row.mod} del={row.del} />
              </Box>
            </Box>
            {/* Short SHA: press to select the row and reveal the full SHA (host panel has no clipboard, E-05; Button takes text-only children, E-07) */}
            <Box width={colW(COL_SHA)} shrink={false}>
              <Button variant="ghost" size="xs" disabled={false} onPress={() => props.onShaPress(row.sha)}>
                {row.sha === 'WIP' ? 'WIP' : row.sha.slice(0, 7)}
              </Button>
            </Box>
          </Box>
        )
      })}
      {props.hasNewer || props.hasMore ? (
        <Box direction="row" align="center" gap="xs" paddingX="sm" shrink={false}>
          {props.hasNewer ? (
            <Button variant="outline" size="xs" disabled={props.loadingMore} onPress={props.onLoadNewer}>
              {t.ui.loadNewer}
            </Button>
          ) : null}
          {props.hasMore ? (
            <Button variant="outline" size="xs" disabled={props.loadingMore} onPress={props.onLoadMore}>
              {t.ui.loadOlder}
            </Button>
          ) : null}
          {props.loadingMore ? <Spinner label={t.ui.loading} /> : null}
        </Box>
      ) : null}
    </Box>
  )
}
