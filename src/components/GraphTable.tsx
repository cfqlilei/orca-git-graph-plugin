// CMP-002 GraphTable: the upper region's seven-column commit table, revamped order
// refs → graph → message(grow) → author → datetime → sha → changes (REQ-001).
// E-04/D-006 adjustment: component panels have no DOM/SVG or scroll-position feedback → the graph
// column is a fixed-width lane glyph column, rendered page-wide + a Load-more button for paging
// (the host Table component takes scalar cells only and cannot carry the graph column, so this view is custom-drawn).
// Revamp: the message cell grows into the remaining panel width (REQ-003), every column carries its
// own shrink floor (REQ-004, metrics in ./logic/table-metrics.mjs), and branches checked out by a
// worktree show a folder icon with the worktree path tooltip (REQ-009).
// Revamp 2: no horizontal scroll — columns shrink to their floors with truncating cells (REQ-001),
// and the changes cell shows the count only (REQ-009, D-002).
// Table redesign (DP-20261129-06): column geometry has a single source — the 20px handle slot is a
// first-class grid cell shared by all three row skeletons (header/data/elbow, REQ-001), the
// double-press column fit moved onto the header column-name buttons with a 2px muted gray line in
// the header slots (REQ-002, D-001), datetime/sha/changes and the graph column center their
// content (REQ-003), the refs cell order is primary → +N → worktree icon → ahead/behind (REQ-004),
// and the row separators are gone (ruling 1A / REQ-005).
// Acceptance fixes (DP-20261129-07): the primary badge truncates against the effective refs
// column width (REQ-001), the +N expansion is a vertical list of exactly the extra refs (REQ-002),
// the message cell is a pressable row-select vehicle whose tooltip carries the full value, like
// the badge's (REQ-005/006). R-104 fix (verifier follow-up): the host Button never truncates its
// text, so the message button text is budgeted — the pinned autofit width drives the cap, and the
// grow mode falls back to a conservative constant — while the tooltip keeps the full value.
// DP-20261129-09: the graph column name joins the double-press system as the lane-density tier
// cycle (REQ-001/002); fit-mode message truncation shares the autofit unit scale (CJK = 2 units,
// REQ-003) and the refs badge budget subtracts the row's auxiliary element reservation (REQ-004).
import { Badge, Box, Button, EmptyState, IconButton, Row, Spinner, Text } from 'orca'
import type { OrcaNode } from 'orca'
import type { CommitRow } from '../protocol'
import { stringsFor } from '../i18n.mjs'
import type { GlyphLine } from '../logic/lane-layout.mjs'
import { laneTierGeometry } from '../logic/lane-layout.mjs'
import { autofitWidth, isDoubleClick } from '../logic/col-autofit.mjs'
import type { LastPress } from '../logic/col-autofit.mjs'
import { clipTextByUnits, aheadBehindText, ellipsizeLabel, ellipsizeRef, extraRefCount, fullRefsOf, primaryRefOf } from '../logic/refs-cell.mjs'
import type { RefEntry } from '../logic/refs-cell.mjs'
import { badgeCharBudget, BASE_WIDTHS, formatDatetime, HANDLE_SLOT_PX, MESSAGE_CHAR_MAX, MIN_WIDTHS, REFS_AUX_PX, refsBadgeBudget, scalePx } from '../logic/table-metrics.mjs'
import type { MetricColId, WidthPreset } from '../logic/table-metrics.mjs'
import { LaneGlyph } from './LaneGlyph'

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
  /** Changed file count; null when the host page carries no statistics (empty cell). */
  files: number | null
  add: number | null
  mod: number | null
  del: number | null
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
  /** Lane density tier index (persisted layout.laneTier, DP-20261129-09). */
  laneTier: number
  /** Cycle the lane density tier (paired double press on the graph column header). */
  onLaneTierCycle: () => void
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
  /** Lane emphasized by the refs highlight (null = no dim, REQ-003 revamp 2). */
  emphasizeLane: number | null
  /** Row whose refs list is expanded (single open, session state, REQ-003 revamp 2). */
  expandedRefsSha: string | null
  /** Toggle a row's refs expansion. */
  onToggleRefsExpand: (sha: string) => void
  /** Ref badge / list-item press: highlight the row + emphasize its lane; same target cancels. */
  onRefHighlight: (sha: string) => void
}

/**
 * Tone of a full raw ref for the expanded-list dot (single-ref classification via refs-cell,
 * REQ-003 revamp 2; 'HEAD -> x' accents, tags green, remotes neutral, locals accent).
 */
function toneOfFullRef(ref: string): RefEntry['tone'] {
  return primaryRefOf([ref])?.tone ?? 'neutral'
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

/** Previous fit-handle press (module-level pairing state for the single panel instance). */
let lastFitPress: LastPress | null = null

/**
 * Seven-column commit table: header (column-name fit buttons) + glyph line sequence + load-more.
 */
export function GraphTable(props: GraphTableProps) {
  const t = stringsFor(props.locale)
  // Effective column widths: a double-press fit override wins, otherwise the preset scaling
  // (every fixed column goes through colW so preset switches stay table-wide consistent; each
  // column clamps at its own minimum, REQ-004)
  const colW = (col: FixedCol): number => props.colWidths[col] ?? scalePx(BASE_WIDTHS[col], props.widthScale, MIN_WIDTHS[col])
  /**
   * Fixed-column Box props: preset width over the column's shrink floor (REQ-001, revamp 2). An
   * active autofit override pins the exact width (shrink lock); otherwise the column shrinks freely
   * down to its floor so the table never overflows the panel horizontally.
   */
  const colProps = (col: FixedCol): { width: number; minWidth: number; shrink?: boolean } =>
    props.colWidths[col] !== undefined
      ? { width: colW(col), minWidth: MIN_WIDTHS[col], shrink: false }
      : { width: colW(col), minWidth: MIN_WIDTHS[col] }
  /**
   * Centered fixed-column Box props: datetime/sha/changes center their header label and cell
   * content horizontally (REQ-003); refs/message/author keep the default left alignment.
   */
  const centerColProps = (col: FixedCol) => ({ ...colProps(col), direction: 'row' as const, justify: 'center' as const })
  /** Tier geometry every LaneGlyph and the graph column width derive from (single source). */
  const geo = laneTierGeometry(props.laneTier)
  const graphWidth = props.laneCount * geo.slotPx + 8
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
  /** Empty handle slot for data/elbow rows: a first-class 20px grid cell (REQ-001, CMP-002 slot). */
  const slot = () => <Box width={HANDLE_SLOT_PX} shrink={false} />
  /**
   * Graph-column press: pairs two presses on the graph column name into a lane-density tier
   * cycle (DP-20261129-09 REQ-001). It shares the single module-level pairing record with the
   * metric fit handles — the column id 'graph' keeps the two gesture families from pairing.
   */
  const onGraphPress = (): void => {
    const now = Date.now()
    if (isDoubleClick(lastFitPress, now, 'graph')) {
      lastFitPress = null
      props.onLaneTierCycle()
      return
    }
    lastFitPress = { colId: 'graph', time: now }
  }

  /**
   * Header handle slot: a 2×16 muted gray line centered inside the 20px slot (REQ-002, D-001 —
   * the declarative Button cannot gray its text, so the separator is a pure-visual Box; the fit
   * gesture moved onto the column-name button).
   */
  const fitSlot = () => (
    <Box direction="row" align="center" justify="center" width={HANDLE_SLOT_PX} shrink={false}>
      <Box width={2} height={16} background="muted" />
    </Box>
  )
  /**
   * Header column-name button carrying the double-press fit gesture (REQ-002, D-001: the name
   * itself is the press target — ghost xs keeps it visually quiet; Q-001: no muted/semibold text
   * state exists for declarative Buttons).
   */
  const nameButton = (colId: MetricColId, label: string) => (
    <Button
      variant="ghost"
      size="xs"
      disabled={false}
      tooltip={t.ui.colFitLabel}
      onPress={() => onFitPress(colId)}
    >
      {label}
    </Button>
  )
  /** Message cell: fixed width while a fit override exists, growing otherwise (REQ-003/006).
   *  D-205 (DP-08 REQ-001): explicit row anchoring — an unset direction defaults to column, which
   *  stretches the child Button and centers its label mid-column (F-209); the header name then
   *  loses the shared left start with the row message texts. */
  const messageBox = (content: OrcaNode) =>
    props.colWidths.message !== undefined ? (
      <Box direction="row" align="center" width={props.colWidths.message} shrink={false}>{content}</Box>
    ) : (
      <Box direction="row" align="center" grow shrink minWidth={MIN_WIDTHS.message}>{content}</Box>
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
      {/* Left column group grows so the message cell absorbs the remaining panel width (REQ-003);
          slots after refs and message mirror the data/elbow skeletons (REQ-001) */}
      <Box direction="row" align="center" paddingX="sm" grow shrink={false}>
        <Box {...colProps('refs')} direction="row" align="center">
          {nameButton('refs', t.columns.refs)}
        </Box>
        {fitSlot()}
        <Box width={graphWidth} shrink={false} justify="center">
          {/* Graph column name: a ghost xs Button like the metric names, carrying the paired
              double-press tier cycle (DP-20261129-09 REQ-001); ghost keeps it visually quiet */}
          <Button variant="ghost" size="xs" disabled={false} tooltip={t.ui.laneTierLabel} onPress={onGraphPress}>
            {t.columns.graph}
          </Button>
        </Box>
        {messageBox(nameButton('message', t.columns.message))}
        {fitSlot()}
        <Box {...colProps('author')} direction="row" align="center">
          {nameButton('author', t.columns.author)}
        </Box>
      </Box>
      <Box direction="row" align="center" paddingX="sm" shrink={false}>
        <Box {...centerColProps('datetime')}>
          {nameButton('datetime', t.columns.datetime)}
        </Box>
        {fitSlot()}
        <Box {...centerColProps('sha')}>
          {nameButton('sha', t.columns.sha)}
        </Box>
        {fitSlot()}
        <Box {...centerColProps('changes')}>
          {nameButton('changes', t.columns.changes)}
        </Box>
      </Box>
    </Box>
  )
  return (
    <Box direction="column" gap="none" grow>
      {header}
      {props.lines.map((line, index) => {
        if (line.kind === 'elbow') {
          // Elbow line: non-interactive, the same column skeleton as commit rows including the
          // empty right group (graph x-position parity, REQ-001)
          return (
            <Box key={`elbow-${index}`} direction="row" align="center" height={24} shrink={false}>
              <Box width={2} height={24} shrink={false} />
              <Box direction="row" align="center" paddingX="sm" grow shrink={false}>
                <Box {...colProps('refs')} />
                {slot()}
                <Box width={graphWidth} shrink={false} justify="center">
                  <LaneGlyph slots={line.slots} geo={geo} dimExceptLane={props.emphasizeLane ?? undefined} />
                </Box>
                {messageBox(null)}
                {slot()}
                <Box {...colProps('author')} />
              </Box>
              <Box direction="row" align="center" paddingX="sm" shrink={false}>
                <Box {...centerColProps('datetime')} />
                {slot()}
                <Box {...centerColProps('sha')} />
                {slot()}
                <Box {...centerColProps('changes')} />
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
        const primary = row.kind === 'wip' ? null : primaryRefOf(row.refs)
        const extra = row.kind === 'wip' ? 0 : extraRefCount(row.refs)
        // Auxiliary elements rendered after the primary badge (DP-20261129-09 REQ-004): the '+N'
        // Button, the worktree icon and the ahead/behind text each reserve width, and every
        // present one adds a cell gap — the badge budget is what remains of the refs column
        const auxCount = (extra > 0 ? 1 : 0) + (row.worktree !== null ? 1 : 0) + (row.ahead !== null || row.behind !== null ? 1 : 0)
        const auxPx =
          (extra > 0 ? REFS_AUX_PX.more : 0) +
          (row.worktree !== null ? REFS_AUX_PX.worktree : 0) +
          (row.ahead !== null || row.behind !== null ? REFS_AUX_PX.aheadBehind : 0) +
          auxCount * REFS_AUX_PX.gap
        const expanded = props.expandedRefsSha === row.sha
        return (
          <Box key={`row-${row.sha}`} direction="column" shrink={false}>
            <Box
              direction="row"
              align="center"
              height={24}
              background={highlighted ? 'warning' : selected ? 'accent' : 'none'}
              shrink={false}
            >
              {/* Left bar marker for the HEAD row */}
              <Box width={2} height={24} background={row.isHead ? 'accent' : 'none'} shrink={false} />
              {/* Row body: pure Box column layout (E-07: Button takes text-only children, whole-row
                  press is impossible, so selection happens via the short SHA) */}
              <Box direction="row" align="center" gap="none" paddingX="sm" grow shrink={false}>
                <Box {...colProps('refs')} direction="row" align="center" gap="xs">
                  {row.kind === 'wip' ? <Badge tone="warning">{t.ui.wipBadge}</Badge> : null}
                  {/* Primary ref: one pressable badge (ghost Button — the host Badge takes no
                      onPress); press highlights the row and emphasizes its lane (REQ-003). The
                      truncation budget derives from the effective column width minus the row's
                      auxiliary element reservation (DP-20261129-09 REQ-004) so a wide enough column
                      shows the full name (REQ-001, DP-07), and the tooltip carries the untruncated
                      value (REQ-006) */}
                  {primary !== null ? (
                    <Button
                      variant="ghost"
                      tone={primary.tone}
                      size="xs"
                      disabled={false}
                      tooltip={primary.label}
                      onPress={() => props.onRefHighlight(row.sha)}
                    >
                      {ellipsizeRef(primary.label, refsBadgeBudget(colW('refs'), auxPx))}
                    </Button>
                  ) : null}
                  {/* '+N' counter beyond the primary: expands the row's full ref list (single open) */}
                  {extra > 0 ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={false}
                      tooltip={t.ui.refsMoreLabel}
                      onPress={() => props.onToggleRefsExpand(row.sha)}
                    >
                      {`+${extra}`}
                    </Button>
                  ) : null}
                  {/* Worktree marker right beside the count pill: the branch is checked out by a
                      worktree (REQ-009 / 3A; tooltip carries the worktree root path) */}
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
                  {/* Ahead/behind text closes the cell (REQ-004: icon before the counts) */}
                  {row.ahead !== null || row.behind !== null ? (
                    <Text size="xs" muted>{aheadBehindText(row.ahead, row.behind)}</Text>
                  ) : null}
                </Box>
                {slot()}
                <Box width={graphWidth} shrink={false} justify="center">
                  <LaneGlyph slots={line.slots} geo={geo} dimExceptLane={props.emphasizeLane ?? undefined} />
                </Box>
                {messageBox(
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={false}
                    tooltip={ellipsizeLabel(row.message)}
                    onPress={() => props.onRowSelect(row.sha)}
                  >
                    {props.colWidths.message !== undefined
                      ? clipTextByUnits(row.message, badgeCharBudget(props.colWidths.message))
                      : ellipsizeLabel(row.message, MESSAGE_CHAR_MAX)}
                  </Button>
                )}
                {slot()}
                <Box {...colProps('author')}>
                  <Text size="xs" muted truncate>{row.author}</Text>
                </Box>
              </Box>
              <Box direction="row" align="center" gap="none" paddingX="sm" shrink={false}>
                <Box {...centerColProps('datetime')}>
                  <Text size="xs" muted truncate>{row.datetime || '–'}</Text>
                </Box>
                {slot()}
                {/* Short SHA: press to select the row and reveal the full SHA (P0 Q-001: execCommand
                    copy is not viable in the host frame, display-only downgrade per 2A) */}
                <Box {...centerColProps('sha')}>
                  <Button variant="ghost" size="xs" disabled={false} onPress={() => props.onShaPress(row.sha)}>
                    {row.sha === 'WIP' ? 'WIP' : row.sha.slice(0, 7)}
                  </Button>
                </Box>
                {slot()}
                {/* Changes cell: the count only (REQ-009 revamp 2, D-002); a host page without
                    per-commit statistics leaves the cell empty instead of a made-up zero */}
                <Box {...centerColProps('changes')}>
                  <Text size="xs" muted truncate>{row.files ?? ''}</Text>
                </Box>
              </Box>
            </Box>
            {/* Refs expansion row (single open, session state): full ref names beyond the primary
                badge, one per line (vertical column, REQ-002 DP-07 — the item count equals '+N'
                exactly); a list-item press highlights the row and collapses the list */}
            {expanded ? (
              <Box direction="column" align="start" gap="xs" background="muted" paddingX="sm" shrink={false}>
                {fullRefsOf(row.refs).map((full) => (
                  <Box key={`ref-${full}`} direction="row" align="center" gap="none" shrink={false}>
                    <Text size="xs" tone={toneOfFullRef(full)}>{'●'}</Text>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={false}
                      tooltip={full}
                      onPress={() => {
                        props.onRefHighlight(row.sha)
                        props.onToggleRefsExpand(row.sha)
                      }}
                    >
                      {full}
                    </Button>
                  </Box>
                ))}
              </Box>
            ) : null}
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
