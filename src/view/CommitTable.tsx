import { useEffect, useRef, useState } from 'react'
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent
} from 'react'
import { LANE_SLOT_PX, type GlyphLine } from '../logic/lane-layout.mjs'
import { LineStats } from './LineStats'
import type { Scene } from '../graph/scene.mjs'
import type { MovableColumn, ToggleColumn } from '../state/store.mjs'
import type { TableRowVM } from '../state/rows.mjs'
import type { BadgeFlags, RefEntry, RefsLinkStyle } from '../logic/refs-cell.mjs'
import { leftColumnOf, RESIZE_KEY_STEP_PX, resizeWidth } from '../logic/col-autofit.mjs'
import { changesTextOf, changesTitleOf } from '../logic/changes-cell.mjs'
import { pagingLabel } from '../logic/scroll-window.mjs'
import { GRAPH_MIN_PX, graphMaxWidthOf, MIN_WIDTHS } from '../logic/table-metrics.mjs'
import { GraphCell } from './GraphCell'
import { RefsCell } from './RefsCell'

/** Fixed column ids carrying a width (message grows unless fitted or dragged). */
type ColId = 'refs' | MovableColumn
type HeadColId = ColId | 'graph'

function movable(col: HeadColId): col is MovableColumn {
  return col !== 'refs' && col !== 'graph'
}

/** CommitTable props. */
export interface CommitTableProps {
  lines: GlyphLine[]
  scene: Scene
  rowsBySha: Map<string, TableRowVM>
  /** Effective column widths (px); message is the fitted width or null while it grows. */
  widths: Record<Exclude<ColId, 'message'>, number> & { message: number | null }
  graphWidth: number
  selectedSha: string | null
  expandedRefsSha: string | null
  loading: boolean
  /** Kind of the block load in flight ('older' | 'newer' | 'statistics'), null while idle. */
  loadingKind: 'older' | 'newer' | 'statistics' | null
  /** Whether rows older than the window still exist (the footer shows the end notice when false). */
  hasMoreOlder: boolean
  empty: boolean
  emptyTitle: string
  emptyDesc: string
  /** Visibility of the toggleable columns (the changes column defaults to hidden). */
  visibleColumns: Record<ToggleColumn, boolean>
  columnOrder: MovableColumn[]
  /** Changes-cell tooltip words (localized 'files changed' unit and separator). */
  changesTitleWords: { unit: string; gap: string }
  /** Locale-resolved labels. */
  labels: {
    columns: Record<ColId | 'graph', string>
    colFit: string
    resizeHandle: string
    refsMore: string
    /** Branch badge status icon tooltips: pushed to remote / current branch / worktree. */
    refsPushed: string
    refsHead: string
    refsWorktree: string
    wipBadge: string
    loading: string
    allLoaded: string
  }
  /** refs-cell presentation per row (primary badge, folded count and badge status facts). */
  refsViewOf: (row: TableRowVM) => { primary: RefEntry | null; extra: number; flags: BadgeFlags }
  /** Connector state per row (current-row thickness); null without a primary badge. */
  refsLinkOfRow: (row: TableRowVM) => { current: boolean } | null
  /** Inline connector variables of one row (the row's --refs-link family). */
  refsLinkStyleOf: (row: TableRowVM, laneColor: string) => RefsLinkStyle
  /** Lane color of one rendered line (the source of every row's connector and badge border color). */
  laneColorOfRow: (index: number) => string
  /** Ref names of an expanded row with their dot tones. */
  expandedRefsOf: (row: TableRowVM) => Array<{ label: string; tone: string }>
  onRowSelect: (sha: string) => void
  onShaPress: (sha: string) => void
  onToggleRefsExpand: (sha: string) => void
  onColFitPress: (colId: HeadColId) => void
  onColFitNow: (colId: HeadColId) => void
  onMoveColumn: (from: MovableColumn, to: MovableColumn) => void
  /** Header context-menu request with viewport coordinates (the caller anchors its menu). */
  onOpenColumnsMenu: (x: number, y: number) => void
  /** Commit row context-menu request: select the row and anchor its menu at the pointer. */
  onRowContextMenu: (sha: string, x: number, y: number) => void
  /** Primary badge context-menu request: select the row and anchor its menu at the pointer. */
  onBadgeContextMenu: (sha: string, x: number, y: number) => void
  /** Expanded ref context-menu request: select the row, keep the list expanded and anchor its menu. */
  onRefContextMenu: (sha: string, ref: string, x: number, y: number) => void
  /** Commit one resized column width (px); the controller persists the layout map. */
  onColResize: (colId: HeadColId, width: number) => void
}

/**
 * Grid template of the table row: fixed px columns; a column without a width (message while it
 * grows) takes the remaining space. Only the rendered columns contribute a track.
 * @param cols visible column ids in render order
 * @param widthOf effective width of one column (null = the growing column)
 */
function gridTemplate(cols: ReadonlyArray<HeadColId>, widthOf: (colId: HeadColId) => number | null): string {
  return cols
    .map((colId) => {
      const width = widthOf(colId)
      return width === null ? `minmax(${MIN_WIDTHS.message}px, 1fr)` : `${width}px`
    })
    .join(' ')
}

/**
 * Commit table: header (fit gestures + resize handles) + glyph lines + scroll-window status footer.
 */
export function CommitTable(props: CommitTableProps) {
  const dragRef = useRef<{ colId: HeadColId; startX: number; startWidth: number } | null>(null)
  /** Live drag width; the table renders it until pointerup commits or pointercancel discards. */
  const [preview, setPreview] = useState<{ colId: HeadColId; width: number } | null>(null)
  const moving = useRef<MovableColumn | null>(null)
  // A panel unmount mid-drag must not leave the body cursor stuck on col-resize
  useEffect(() => () => document.body.classList.remove('col-resizing'), [])
  /** Width of the header cell a handle belongs to (its live rendered width). */
  const cellWidthOf = (handle: HTMLElement): number => handle.parentElement!.getBoundingClientRect().width
  const graphMax = graphMaxWidthOf(props.scene.width)
  const minWidthOf = (colId: HeadColId): number =>
    colId === 'graph' ? GRAPH_MIN_PX : MIN_WIDTHS[colId]
  const resizedWidth = (colId: HeadColId, start: number, delta: number) =>
    resizeWidth(start, delta, minWidthOf(colId), colId === 'graph' ? graphMax : undefined)
  const widths = { ...props.widths, graph: props.graphWidth, ...(preview && { [preview.colId]: preview.width }) }
  const graphWidth = widths.graph
  const visibleCols: HeadColId[] = [
    'refs', 'graph', ...props.columnOrder.filter((col) => col === 'message' || props.visibleColumns[col])
  ]
  const template = { gridTemplateColumns: gridTemplate(visibleCols, (col) => widths[col]) }
  const trackWidth = visibleCols.reduce((sum, col) => sum + (widths[col] ?? MIN_WIDTHS.message), 0)
  const minWidth = `calc(${trackWidth}px + ${visibleCols.length - 1} * var(--column-gap))`

  /** End the gesture: clear the preview, the drag record and the body cursor class. */
  function finishDrag(): void {
    dragRef.current = null
    setPreview(null)
    document.body.classList.remove('col-resizing')
  }


  /** Pointer press on a handle: capture the pointer and record the gesture origin. */
  function onHandlePointerDown(colId: HeadColId, event: ReactPointerEvent<HTMLSpanElement>): void {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      colId,
      startX: event.clientX,
      startWidth: cellWidthOf(event.currentTarget)
    }
    document.body.classList.add('col-resizing')
  }

  /** Pointer move: show the clamped preview width of the dragged column. */
  function onHandlePointerMove(colId: HeadColId, event: ReactPointerEvent<HTMLSpanElement>): void {
    const drag = dragRef.current
    if (drag === null || drag.colId !== colId) {
      return
    }
    setPreview({ colId, width: resizedWidth(colId, drag.startWidth, event.clientX - drag.startX) })
  }

  /** Pointer release: commit the final width through the caller (persisted by the controller). */
  function onHandlePointerUp(colId: HeadColId, event: ReactPointerEvent<HTMLSpanElement>): void {
    const drag = dragRef.current
    if (drag === null || drag.colId !== colId) {
      return
    }
    const width = resizedWidth(colId, drag.startWidth, event.clientX - drag.startX)
    finishDrag()
    if (event.clientX !== drag.startX) {
      // A press without movement is not a drag: it must not pin the column to the default width
      props.onColResize(colId, width)
    }
  }

  /** Pointer cancel: discard the preview without writing a width. */
  function onHandlePointerCancel(colId: HeadColId): void {
    if (dragRef.current?.colId === colId) {
      finishDrag()
    }
  }

  function onHandleKeyDown(colId: HeadColId, event: ReactKeyboardEvent<HTMLSpanElement>): void {
    if (colId === 'graph' && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault()
      if (event.key === 'Home') props.onColFitNow(colId)
      else props.onColResize(colId, graphMax)
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return
    }
    event.preventDefault()
    const step = colId === 'graph' ? LANE_SLOT_PX : RESIZE_KEY_STEP_PX
    const delta = event.key === 'ArrowRight' ? step : -step
    props.onColResize(colId, resizedWidth(colId, cellWidthOf(event.currentTarget), delta))
  }

  function onHandleDoubleClick(colId: HeadColId): void {
    const target = colId === 'graph' ? colId : leftColumnOf(visibleCols, colId)
    if (target !== null) {
      props.onColFitNow(target)
    }
  }

  if (props.loading) {
    return <div className="table-state">{props.labels.loading}</div>
  }
  /** Footer status of the scroll window (older load in flight / end of history / nothing). */
  const footerText = pagingLabel({
    loadingKind: props.loadingKind,
    hasMoreOlder: props.hasMoreOlder,
    loadingLabel: props.labels.loading,
    allLoadedLabel: props.labels.allLoaded
  })
  return (
    <div className="commit-table" style={{ minWidth }}>
      <div
        className="table-head"
        style={template}
        onContextMenu={(event) => {
          event.preventDefault()
          props.onOpenColumnsMenu(event.clientX, event.clientY)
        }}
      >
        {visibleCols.map((col) => (
          <div
            key={col}
            className={col === 'refs' ? 'col-head col-head-refs' : 'col-head'}
            onDragOver={(event) => {
              if (moving.current && movable(col)) event.preventDefault()
            }}
            onDrop={(event) => {
              if (!moving.current || !movable(col)) return
              event.preventDefault()
              props.onMoveColumn(moving.current, col)
              moving.current = null
            }}
          >
            <button
              type="button"
              className="col-name"
              draggable={movable(col)}
              onDragStart={(event) => {
                if (!movable(col)) return
                moving.current = col
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => { moving.current = null }}
              title={props.labels.colFit}
              onClick={() => props.onColFitPress(col)}
            >
              {props.labels.columns[col]}
            </button>
            <span
              className="col-resize"
              role="separator"
              aria-orientation="vertical"
              aria-valuemin={col === 'graph' ? GRAPH_MIN_PX : undefined}
              aria-valuemax={col === 'graph' ? graphMax : undefined}
              aria-valuenow={col === 'graph' ? graphWidth : undefined}
              aria-label={`${props.labels.resizeHandle}: ${props.labels.columns[col]}`}
              title={`${props.labels.resizeHandle}: ${props.labels.columns[col]}`}
              tabIndex={0}
              onPointerDown={(event) => onHandlePointerDown(col, event)}
              onPointerMove={(event) => onHandlePointerMove(col, event)}
              onPointerUp={(event) => onHandlePointerUp(col, event)}
              onPointerCancel={() => onHandlePointerCancel(col)}
              onKeyDown={(event) => onHandleKeyDown(col, event)}
              onDoubleClick={() => onHandleDoubleClick(col)}
            />
          </div>
        ))}
      </div>
      {props.empty ? (
        <div className="table-state">
          <strong>{props.emptyTitle}</strong>
          <span>{props.emptyDesc}</span>
        </div>
      ) : props.lines.map((line, index) => {
        const row = props.rowsBySha.get(line.sha ?? '')
        if (!row) {
          return null
        }
        const refs = props.refsViewOf(row)
        const selected = props.selectedSha === row.sha
        const expanded = props.expandedRefsSha === row.sha
        const changesText = changesTextOf(row)
        const changesTitle = changesTitleOf(row, props.changesTitleWords)
        const link = props.refsLinkOfRow(row)
        const rowStyle: CSSProperties =
          link === null
            ? template
            : { ...template, ...props.refsLinkStyleOf(row, props.laneColorOfRow(index)) }
        const className = `table-row${row.kind === 'wip' ? ' wip' : ''}${selected ? ' selected' : ''}`
        return (
          <div key={`row-${row.sha}`} className="table-row-group">
            {/* data-row-sha marks the anchor row the upper container re-measures after a load */}
            <div
              className={className}
              style={rowStyle}
              data-row-sha={row.sha}
              onContextMenu={(event) => {
                // The WIP row has no commit of its own: it suppresses the native menu and opens none.
                event.preventDefault()
                if (row.kind === 'wip') {
                  return
                }
                props.onRowSelect(row.sha)
                props.onRowContextMenu(row.sha, event.clientX, event.clientY)
              }}
            >
              {visibleCols.map((col) => {
                if (col === 'refs') {
                  return (
                    <RefsCell
                      key={col}
                      isWip={row.kind === 'wip'}
                      primary={refs.primary}
                      extra={refs.extra}
                      flags={refs.flags}
                      wipBadge={props.labels.wipBadge}
                      refsMoreLabel={props.labels.refsMore}
                      iconLabels={{
                        head: props.labels.refsHead,
                        pushed: props.labels.refsPushed,
                        worktree: props.labels.refsWorktree
                      }}
                      onBadgePress={() => props.onRowSelect(row.sha)}
                      onBadgeContextMenu={(x, y) => {
                        props.onRowSelect(row.sha)
                        props.onBadgeContextMenu(row.sha, x, y)
                      }}
                      onMorePress={() => props.onToggleRefsExpand(row.sha)}
                    />
                  )
                }
                if (col === 'graph') {
                  return (
                    <span key={col} className="graph-cell">
                      <GraphCell
                        row={props.scene.rows[index]}
                        width={props.scene.width}
                        hasRefsLink={link !== null}
                      />
                    </span>
                  )
                }
                if (col === 'message') {
                  return (
                    <button key={col} type="button" className="message-cell" title={row.message} onClick={() => props.onRowSelect(row.sha)}>
                      {row.message}
                    </button>
                  )
                }
                if (col === 'author') {
                  return (
                    <span key={col} className="author-cell" title={row.author}>
                      {row.author}
                    </span>
                  )
                }
                if (col === 'datetime') {
                  return (
                    <span key={col} className="datetime-cell">
                      {row.datetime || '–'}
                    </span>
                  )
                }
                if (col === 'sha') {
                  return (
                    <button key={col} type="button" className="sha-cell" onClick={() => props.onShaPress(row.sha)}>
                      {row.sha === 'WIP' ? 'WIP' : row.sha.slice(0, 7)}
                    </button>
                  )
                }
                return (
                  <span key={col} className="changes-cell" title={changesTitle === '' ? undefined : changesTitle}>
                    <span>{changesText}</span>
                    {changesText !== '' && <LineStats add={row.insertions} del={row.deletions} />}
                  </span>
                )
              })}
            </div>
            {expanded ? (
              <div className="refs-expanded">
                {props.expandedRefsOf(row).map((ref) => (
                  <button
                    key={ref.label}
                    type="button"
                    className={`expanded-ref tone-${ref.tone}`}
                    title={ref.label}
                    onClick={() => {
                      props.onRowSelect(row.sha)
                      props.onToggleRefsExpand(row.sha)
                    }}
                    onContextMenu={(event) => {
                      // Right-click keeps the list expanded and opens the commit-row menu for this ref.
                      event.preventDefault()
                      props.onRowSelect(row.sha)
                      props.onRefContextMenu(row.sha, ref.label, event.clientX, event.clientY)
                    }}
                  >
                    <span className="ref-dot">●</span>
                    {ref.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )
      })}
      {props.empty || footerText === null ? null : (
        <div className="paging">
          <span className="muted">{footerText}</span>
        </div>
      )}
    </div>
  )
}
