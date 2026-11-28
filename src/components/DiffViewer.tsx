// CMP-004 DiffViewer: hunk-slice rendering with side-by-side / inline dual modes (mode switches only re-layout, never re-fetch).
// Row render window (E-06): the host component tree caps nodes/bytes, so diff rows render windowed; the rest extends via a button.
import { Box, Button, Callout, EmptyState, Row, Spinner, Text } from 'orca'
import type { DiffHunk } from '../protocol'
import { alignHunkLines, flattenHunkLines, parseHunkHeader } from '../logic/diff-parse.mjs'
import type { AlignedRow, FlatRow } from '../logic/diff-parse.mjs'
import { rowsShownLine, stringsFor } from '../i18n.mjs'

/** Diff display mode. */
export type DiffMode = 'side-by-side' | 'inline'

/** Diff data-plane state (accumulated hunks + slice cursor). */
export interface DiffViewState {
  status: 'idle' | 'loading' | 'error' | 'ready'
  hunks: DiffHunk[]
  hasMore: boolean
  cursor: number | null
  truncated: boolean
  error: string | null
}

/** Line-number column width (px). */
const LINE_NO_PX = 38

/** DiffViewer props. */
export interface DiffViewerProps {
  /** Host UI language (resolved by the panel; components never read env). */
  locale: string
  state: DiffViewState
  mode: DiffMode
  /** Mode switch (persisted by the panel as a user preference). */
  onModeChange: (mode: DiffMode) => void
  /** Row render window cap. */
  rowCap: number
  /** Raise the row window cap. */
  onRaiseRows: () => void
  /** Continue fetching hunk slices. */
  onLoadMoreHunks: () => void
  /** Error-state retry. */
  onRetry: () => void
}

/** Hunk-header line-number start parameters (an invalid header falls back to 1; display-only degradation, never blocking). */
function startsOf(hunk: DiffHunk): { oldStart?: number; newStart?: number } {
  const range = parseHunkHeader(hunk.header)
  return range === null ? {} : { oldStart: range.oldStart, newStart: range.newStart }
}

/** One side-by-side row: old on the left, new on the right, fixed-width line-number columns. */
function SideRow(props: { row: AlignedRow }) {
  const { row } = props
  const oldTone = row.kind === 'ctx' ? undefined : row.kind === 'add' ? undefined : 'danger'
  const newTone = row.kind === 'ctx' ? undefined : row.kind === 'del' ? undefined : 'success'
  return (
    <Box direction="row" shrink={false} height={18}>
      <Box direction="row" align="center" gap="xs" grow shrink={false}>
        <Box width={LINE_NO_PX} shrink={false} align="end">
          <Text size="xs" muted>{row.oldLine === null ? '' : String(row.oldLine)}</Text>
        </Box>
        <Text size="xs" tone={oldTone} truncate>{row.oldText === null ? '' : row.oldText}</Text>
      </Box>
      <Box direction="row" align="center" gap="xs" grow shrink={false}>
        <Box width={LINE_NO_PX} shrink={false} align="end">
          <Text size="xs" muted>{row.newLine === null ? '' : String(row.newLine)}</Text>
        </Box>
        <Text size="xs" tone={newTone} truncate>{row.newText === null ? '' : row.newText}</Text>
      </Box>
    </Box>
  )
}

/** One inline row: single column with context coloring. */
function InlineRow(props: { row: FlatRow }) {
  const { row } = props
  const tone = row.kind === 'add' ? 'success' : row.kind === 'del' ? 'danger' : undefined
  const lineNo = row.kind === 'add' ? row.newLine : row.oldLine
  return (
    <Box direction="row" align="center" gap="xs" shrink={false} height={18}>
      <Box width={LINE_NO_PX} shrink={false} align="end">
        <Text size="xs" muted>{lineNo === null ? '' : String(lineNo)}</Text>
      </Box>
      <Text size="xs" tone={tone} truncate>{row.text}</Text>
    </Box>
  )
}

/**
 * Diff view: mode-switch row + hunk sequence (header + row window) + slice continuation/truncation notices.
 */
export function DiffViewer(props: DiffViewerProps) {
  const { state } = props
  const t = stringsFor(props.locale)
  if (state.status === 'idle') {
    return (
      <Text muted size="xs">
        {t.ui.selectFileHint}
      </Text>
    )
  }
  if (state.status === 'loading') {
    return <Spinner label={t.ui.loading} />
  }
  if (state.status === 'error') {
    return (
      <Callout tone="danger" title={t.ui.diffLoadFailed}>
        <Text size="xs">{state.error}</Text>
        <Button variant="outline" size="xs" disabled={false} onPress={props.onRetry}>
          {t.ui.retry}
        </Button>
      </Callout>
    )
  }
  const modeRow = (
    <Row gap="xs" align="center">
      <Button
        variant={props.mode === 'side-by-side' ? 'solid' : 'outline'}
        size="xs"
        disabled={false}
        onPress={() => props.onModeChange('side-by-side')}
      >
        {t.ui.diffModeSideBySide}
      </Button>
      <Button
        variant={props.mode === 'inline' ? 'solid' : 'outline'}
        size="xs"
        disabled={false}
        onPress={() => props.onModeChange('inline')}
      >
        {t.ui.diffModeInline}
      </Button>
    </Row>
  )
  if (state.hunks.length === 0) {
    return (
      <Box direction="column" gap="sm">
        {modeRow}
        <EmptyState icon="file-text" title={t.ui.noDiffTitle} description={t.ui.noDiffDesc} />
      </Box>
    )
  }
  // Row window: rows accumulate across hunks; the part beyond the window extends via the show-more-rows button
  const rendered: Array<{ hunk: DiffHunk; rows: Array<AlignedRow> | Array<FlatRow> }> = []
  let used = 0
  let total = 0
  for (const hunk of state.hunks) {
    const starts = startsOf(hunk)
    const rows =
      props.mode === 'side-by-side'
        ? alignHunkLines(hunk.lines, starts)
        : flattenHunkLines(hunk.lines, starts)
    total += rows.length
    if (used < props.rowCap) {
      const slice = rows.slice(0, props.rowCap - used)
      used += slice.length
      rendered.push({ hunk, rows: slice })
    }
  }
  return (
    <Box direction="column" gap="xs">
      {modeRow}
      {state.truncated ? (
        <Callout tone="warning" title={t.ui.truncatedTitle}>
          <Text size="xs">{t.ui.truncatedDesc}</Text>
        </Callout>
      ) : null}
      <Box direction="column" gap="none" height={320} scroll="y" shrink={false}>
        {rendered.map((part, index) => (
          <Box key={`hunk-${index}`} direction="column" gap="none" shrink={false}>
            <Text size="xs" muted weight="semibold">{part.hunk.header}</Text>
            {part.rows.map((row, rowIndex) =>
              props.mode === 'side-by-side' ? (
                <SideRow key={`r-${rowIndex}`} row={row as AlignedRow} />
              ) : (
                <InlineRow key={`r-${rowIndex}`} row={row as FlatRow} />
              )
            )}
          </Box>
        ))}
      </Box>
      {total > props.rowCap ? (
        <Row gap="xs" align="center">
          <Text size="xs" muted>{rowsShownLine(props.locale, props.rowCap, total)}</Text>
          <Button variant="outline" size="xs" disabled={false} onPress={props.onRaiseRows}>
            {t.ui.showMoreRows}
          </Button>
        </Row>
      ) : null}
      {state.hasMore ? (
        <Row gap="xs" align="center">
          <Button variant="outline" size="xs" disabled={false} onPress={props.onLoadMoreHunks}>
            {t.ui.loadMoreHunks}
          </Button>
        </Row>
      ) : null}
    </Box>
  )
}
