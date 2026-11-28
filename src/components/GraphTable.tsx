// CMP-002 GraphTable: the upper region's seven-column commit table, revamped order
// refs → graph → message(grow) → author → datetime → sha → changes (REQ-001).
// E-04/D-006 adjustment: component panels have no DOM/SVG or scroll-position feedback → the graph
// column is a fixed-width lane glyph column, rendered page-wide + a Load-more button for paging
// (the host Table component takes scalar cells only and cannot carry the graph column, so this view is custom-drawn).
// Revamp: the message cell grows into the remaining panel width (REQ-003), every column carries its
// own minimum width (REQ-004, metrics in ./logic/table-metrics.mjs), a 1px row separator sits between
// rows with a gap over the graph column so lane verticals stay continuous (REQ-011/REQ-010), and
// branches checked out by a worktree show a folder icon with the worktree path tooltip (REQ-009).
import { Badge, Box, Button, EmptyState, IconButton, Row, Spinner, Text } from 'orca'
import type { OrcaNode } from 'orca'
import type { CommitRow } from '../protocol'
import { stringsFor } from '../i18n.mjs'
import type { Strings } from '../i18n.mjs'
import type { GlyphLine } from '../logic/lane-layout.mjs'
import { autofitWidth, isDoubleClick } from '../logic/col-autofit.mjs'
import type { LastPress } from '../logic/col-autofit.mjs'
import { BASE_WIDTHS, formatDatetime, MIN_WIDTHS, scalePx } from '../logic/table-metrics.mjs'
import type { MetricColId, WidthPreset } from '../logic/table-metrics.mjs'
import { LANE_SLOT_PX, LaneGlyph } from './LaneGlyph'

/** Preset type re-export (RepoBar and the panel import it from here, D-009). */
export type { WidthPreset } from '../logic/table-metrics.mjs'

/** Fixed-width metric columns (message grows, so it has no base width). */
type FixedCol = Exclude<MetricColId, 'message'>

/** Row view model: one shape for commit rows and the WIP virtual row. */
export interface TableRowVM {
  kind: 'commit' | 'wip'
  sha: string
  /** Displayed as yyyy/mm/dd hh:mm (REQ-002); empty on the WIP row. */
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
  /** Worktree root path checking out one of this row's branches (null when none, REQ-009). */
  worktree: string | null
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
  /** SHA press (host has no clipboard; reveals the full SHA instead, E-05 / P0 Q-001 downgrade). */
  onShaPress: (sha: string) => void
  /** Column-width preset scale factor (1 is the normal preset). */
  widthScale: number
  /** Double-press column-fit overrides (colId → px; the panel persists them, REQ-006). */
  colWidths: Record<string, number>
  /** Column-fit toggle from a paired double press (width null restores the preset default). */
  onColAutofit: (colId: MetricColId, width: number | null) => void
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

/** CommitRow → row view model (ahead/behind and worktree filled by the caller). */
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
    behind: null,
    worktree: null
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

/** Previous fit-handle press (module-level pairing state for the single panel instance). */
let lastFitPress: LastPress | null = null

/**
 * Seven-column commit table: header (with fit handles) + glyph line sequence + row separators + load-more.
 */
export function GraphTable(props: GraphTableProps) {
  const t = stringsFor(props.locale)
  // Effective column widths: a double-press fit override wins, otherwise the preset scaling
  // (every fixed column goes through colW so preset switches stay table-wide consistent; each
  // column clamps at its own minimum, REQ-004)
  const colW = (col: FixedCol): number => props.colWidths[col] ?? scalePx(BASE_WIDTHS[col], props.widthScale, MIN_WIDTHS[col])
  const graphWidth = props.laneCount * LANE_SLOT_PX + 8
  /** Fit-handle press: pairs two presses on the same handle into a fit/restore toggle (REQ-006). */
  const onFitPress = (colId: MetricColId): void => {
    const now = Date.now()
    if (isDoubleClick(lastFitPress, now, colId)) {
      lastFitPress = null
      if (props.colWidths[colId] !== undefined) {
        props.onColAutofit(colId, null)
        return
      }
      // Content width over the current page rows; empty pages keep the default (TC-005-3)
      const rows = [...props.rowsBySha.values()].map((row) => ({
        refs: row.refs.join(' '),
        message: row.message,
        author: row.author,
        datetime: row.datetime,
        sha: row.kind === 'wip' ? 'WIP' : row.sha.slice(0, 7)
      }))
      const width = autofitWidth(rows, colId)
      if (width > 0) {
        props.onColAutofit(colId, width)
      }
      return
    }
    lastFitPress = { colId, time: now }
  }
  /** Small pressable handle between header cells (a plain Box takes no onPress, F-01). */
  const fitHandle = (colId: MetricColId) => (
    <IconButton
      icon="more"
      label={t.ui.colFitLabel}
      tooltip={t.ui.colFitLabel}
      variant="ghost"
      size="xs"
      disabled={false}
      onPress={() => onFitPress(colId)}
    />
  )
  /** Message cell: fixed width while a fit override exists, growing otherwise (REQ-003/006). */
  const messageBox = (content: OrcaNode) =>
    props.colWidths.message !== undefined ? (
      <Box width={props.colWidths.message} shrink={false}>{content}</Box>
    ) : (
      <Box grow shrink minWidth={MIN_WIDTHS.message}>{content}</Box>
    )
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
      {/* Left column group grows so the message cell absorbs the remaining panel width (REQ-003) */}
      <Box direction="row" align="center" paddingX="sm" grow shrink={false}>
        <Box width={colW('refs')} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.refs}</Text>
        </Box>
        {fitHandle('refs')}
        <Box width={graphWidth} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.graph}</Text>
        </Box>
        {messageBox(<Text size="xs" weight="semibold" muted truncate>{t.columns.message}</Text>)}
        {fitHandle('message')}
        <Box width={colW('author')} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.author}</Text>
        </Box>
        {fitHandle('author')}
      </Box>
      <Box direction="row" align="center" paddingX="sm" shrink={false}>
        <Box width={colW('datetime')} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.datetime}</Text>
        </Box>
        {fitHandle('datetime')}
        <Box width={colW('sha')} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.sha}</Text>
        </Box>
        {fitHandle('sha')}
        <Box width={colW('changes')} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.changes}</Text>
        </Box>
      </Box>
    </Box>
  )
  return (
    <Box direction="column" gap="none" scroll="x" grow>
      {header}
      {props.lines.map((line, index) => {
        if (line.kind === 'elbow') {
          // Elbow line: non-interactive, same column skeleton as commit rows (graph x-position parity)
          return (
            <Box key={`elbow-${index}`} direction="row" align="center" height={24} shrink={false}>
              <Box width={2} height={24} shrink={false} />
              <Box direction="row" align="center" paddingX="sm" grow shrink={false}>
                <Box width={colW('refs')} shrink={false} />
                <Box width={graphWidth} shrink={false}>
                  <LaneGlyph slots={line.slots} />
                </Box>
                {messageBox(null)}
                <Box width={colW('author')} shrink={false} />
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
          <Box key={`row-${row.sha}`} direction="column" shrink={false}>
            {/* Row separator before every row except the very first line (REQ-011); the graph
                column segment stays transparent so lane verticals run continuous (REQ-010) */}
            {index > 0 ? (
              <Box direction="row" align="center" height={1} shrink={false}>
                <Box width={2} height={1} shrink={false} />
                <Box direction="row" align="center" paddingX="sm" grow shrink={false}>
                  <Box width={colW('refs')} height={1} background="muted" shrink={false} />
                  <Box width={graphWidth} height={1} shrink={false} />
                  <Box height={1} background="muted" grow />
                  <Box width={colW('author')} height={1} background="muted" shrink={false} />
                </Box>
                <Box direction="row" align="center" paddingX="sm" shrink={false}>
                  <Box width={colW('datetime')} height={1} background="muted" shrink={false} />
                  <Box width={colW('sha')} height={1} background="muted" shrink={false} />
                  <Box width={colW('changes')} height={1} background="muted" shrink={false} />
                </Box>
              </Box>
            ) : null}
            <Box
              direction="row"
              align="center"
              height={24}
              background={selected ? 'accent' : highlighted ? 'warning' : 'none'}
              shrink={false}
            >
              {/* Left bar marker for the HEAD row */}
              <Box width={2} height={24} background={row.isHead ? 'accent' : 'none'} shrink={false} />
              {/* Row body: pure Box column layout (E-07: Button takes text-only children, whole-row
                  press is impossible, so selection happens via the short SHA) */}
              <Box direction="row" align="center" gap="none" paddingX="sm" grow shrink={false}>
                <Box width={colW('refs')} direction="row" align="center" gap="xs" shrink={false}>
                  {row.kind === 'wip' ? <Badge tone="warning">{t.ui.wipBadge}</Badge> : null}
                  {badges.slice(0, 2).map((badge, i) => (
                    <Badge key={`${badge.label}-${i}`} tone={badge.tone}>
                      {badge.label}
                    </Badge>
                  ))}
                  <AheadBehind ahead={row.ahead} behind={row.behind} t={t} />
                  {/* Worktree marker beside the pills: the branch is checked out by a worktree
                      (REQ-009 / 3A; tooltip carries the worktree root path) */}
                  {row.worktree !== null ? (
                    <IconButton
                      icon="folder"
                      label={t.ui.worktreeLabel}
                      tooltip={row.worktree}
                      variant="ghost"
                      size="xs"
                      disabled={false}
                      onPress={() => props.onShaPress(row.sha)}
                    />
                  ) : null}
                </Box>
                <Box width={graphWidth} shrink={false}>
                  <LaneGlyph slots={line.slots} />
                </Box>
                {messageBox(<Text size="xs" weight={row.isHead ? 'semibold' : 'regular'} truncate>{row.message}</Text>)}
                <Box width={colW('author')} shrink={false}>
                  <Text size="xs" muted truncate>{row.author}</Text>
                </Box>
              </Box>
              <Box direction="row" align="center" gap="none" paddingX="sm" shrink={false}>
                <Box width={colW('datetime')} shrink={false}>
                  <Text size="xs" muted>{row.datetime || '–'}</Text>
                </Box>
                {/* Short SHA: press to select the row and reveal the full SHA (P0 Q-001: execCommand
                    copy is not viable in the host frame, display-only downgrade per 2A) */}
                <Box width={colW('sha')} shrink={false}>
                  <Button variant="ghost" size="xs" disabled={false} onPress={() => props.onShaPress(row.sha)}>
                    {row.sha === 'WIP' ? 'WIP' : row.sha.slice(0, 7)}
                  </Button>
                </Box>
                <Box width={colW('changes')} shrink={false}>
                  <ChangesBar files={row.files} add={row.add} mod={row.mod} del={row.del} />
                </Box>
              </Box>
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
