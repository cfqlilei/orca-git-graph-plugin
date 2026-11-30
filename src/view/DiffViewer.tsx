// CMP-004 DiffViewer (html carrier): hunk-slice rendering in side-by-side and inline modes; the mode
// switch only reflows the same rows (both outputs come from logic/diff-parse.mjs, never refetch).
import type { DiffHunk } from '../protocol'
import type { AlignedRow, FlatRow } from '../logic/diff-parse.mjs'
import { alignHunkLines, flattenHunkLines, parseHunkHeader } from '../logic/diff-parse.mjs'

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

/** DiffViewer props. */
export interface DiffViewerProps {
  state: DiffViewState
  mode: DiffMode
  /** Whether the idle state shows the "pick a file" hint (the file list is ready and non-empty). */
  showIdleHint: boolean
  labels: {
    selectFileHint: string
    loading: string
    diffLoadFailed: string
    retry: string
    sideBySide: string
    inline: string
    noDiffTitle: string
    noDiffDesc: string
    truncatedTitle: string
    truncatedDesc: string
    loadMoreHunks: string
  }
  onModeChange: (mode: DiffMode) => void
  onLoadMoreHunks: () => void
  onRetry: () => void
}

/** Hunk-header line-number start parameters (an invalid header falls back to 1). */
function startsOf(hunk: DiffHunk): { oldStart?: number; newStart?: number } {
  const range = parseHunkHeader(hunk.header)
  return range === null ? {} : { oldStart: range.oldStart, newStart: range.newStart }
}

/** One side-by-side row: old left, new right, fixed line-number columns. */
function SideRow(props: { row: AlignedRow }) {
  const { row } = props
  const oldClass = row.kind === 'ctx' ? '' : row.kind === 'add' ? '' : 'del'
  const newClass = row.kind === 'ctx' ? '' : row.kind === 'del' ? '' : 'add'
  return (
    <div className="diff-row side">
      <span className="line-no">{row.oldLine ?? ''}</span>
      <span className={`line-text ${oldClass}`}>{row.oldText ?? ''}</span>
      <span className="line-no">{row.newLine ?? ''}</span>
      <span className={`line-text ${newClass}`}>{row.newText ?? ''}</span>
    </div>
  )
}

/** One inline row: single column with context coloring. */
function InlineRow(props: { row: FlatRow }) {
  const { row } = props
  const lineNo = row.kind === 'add' ? row.newLine : row.oldLine
  return (
    <div className={`diff-row inline ${row.kind}`}>
      <span className="line-no">{lineNo ?? ''}</span>
      <span className="line-text">{row.text}</span>
    </div>
  )
}

/**
 * Diff view: mode buttons + hunk sequence + slice continuation and truncation notices.
 * (The html carrier scrolls natively, so the components row window is gone; large diffs extend by
 * hunk slices through commit.diff's cursor.)
 */
export function DiffViewer(props: DiffViewerProps) {
  const { state, labels } = props
  if (state.status === 'idle') {
    return props.showIdleHint ? <div className="diff-state hint muted">{labels.selectFileHint}</div> : null
  }
  if (state.status === 'loading') {
    return <div className="diff-state muted">{labels.loading}</div>
  }
  if (state.status === 'error') {
    return (
      <div className="diff-state error">
        <strong>{labels.diffLoadFailed}</strong>
        <span>{state.error}</span>
        <button type="button" onClick={props.onRetry}>
          {labels.retry}
        </button>
      </div>
    )
  }
  const modeRow = (
    <div className="diff-modes">
      <button
        type="button"
        className={props.mode === 'side-by-side' ? 'toggle active' : 'toggle'}
        aria-pressed={props.mode === 'side-by-side'}
        onClick={() => props.onModeChange('side-by-side')}
      >
        {labels.sideBySide}
      </button>
      <button
        type="button"
        className={props.mode === 'inline' ? 'toggle active' : 'toggle'}
        aria-pressed={props.mode === 'inline'}
        onClick={() => props.onModeChange('inline')}
      >
        {labels.inline}
      </button>
    </div>
  )
  if (state.hunks.length === 0) {
    return (
      <div className="diff-view">
        {modeRow}
        <div className="diff-state muted">
          <strong>{labels.noDiffTitle}</strong>
          <span>{labels.noDiffDesc}</span>
        </div>
      </div>
    )
  }
  return (
    <div className="diff-view">
      {modeRow}
      {state.truncated ? (
        <div className="diff-state warning">
          <strong>{labels.truncatedTitle}</strong>
          <span>{labels.truncatedDesc}</span>
        </div>
      ) : null}
      <div className="diff-hunks">
        {state.hunks.map((hunk, index) => {
          const starts = startsOf(hunk)
          return (
            <div key={`hunk-${index}`} className="diff-hunk">
              <div className="hunk-header">{hunk.header}</div>
              {props.mode === 'side-by-side'
                ? alignHunkLines(hunk.lines, starts).map((row, rowIndex) => <SideRow key={`r-${rowIndex}`} row={row} />)
                : flattenHunkLines(hunk.lines, starts).map((row, rowIndex) => <InlineRow key={`r-${rowIndex}`} row={row} />)}
            </div>
          )
        })}
      </div>
      {state.hasMore ? (
        <div className="diff-more">
          <button type="button" onClick={props.onLoadMoreHunks}>
            {labels.loadMoreHunks}
          </button>
        </div>
      ) : null}
    </div>
  )
}
