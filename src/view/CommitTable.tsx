// CMP-002 CommitTable: the commit table (refs → graph → message → author → datetime → sha →
// changes), a per-row SVG graph cell, refs expansion rows and the scroll-window status footer
// (loading older / all loaded — no paging buttons). Column widths come from the selectors (preset
// scaling + drag overrides + per-column floors); each header cell carries a pointer/keyboard resize
// handle, and the paired double press on a column name still toggles its fit (the graph name cycles
// the lane tier). A handle double press fits the column on its left at once, and the header context
// menu asks the caller to open the columns menu (DP-20261130-03 REQ-002 / REQ-004). The changes
// column is the one toggleable column, so every grid (header, row) renders from the same
// visible-column list. The graph column may narrow below its lane content width: one scroll state
// translates every row's SVG, and a zero-height sticky overlay row on the same grid template paints
// the hover scrollbar (20261201 graph column narrow/scroll plan). Vertical scrolling of the upper
// region auto-follows the node of the row crossing the viewport's quarter line (a quarter down the
// container, so the followed row is the one being read, not the one leaving the viewport): when that
// node is clipped out of the graph column, an ease-out animation moves the same scroll state until
// the node sits in the column center, and manual thumb/wheel/keyboard input cancels it
// (DP-20261201-10, DP-20261206-02).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject
} from 'react'
import type { GlyphLine } from '../logic/lane-layout.mjs'
import { LineStats } from './LineStats'
import { SCENE_GEOMETRY } from '../graph/scene.mjs'
import type { Scene, SceneRow } from '../graph/scene.mjs'
import type { TableRowVM } from '../state/rows.mjs'
import type { BadgeFlags, RefEntry, RefsLinkStyle } from '../logic/refs-cell.mjs'
import { leftColumnOf, RESIZE_KEY_STEP_PX, resizeWidth } from '../logic/col-autofit.mjs'
import { changesTextOf, changesTitleOf } from '../logic/changes-cell.mjs'
import {
  GRAPH_FOLLOW_MS,
  graphAnchorLine,
  graphEaseOut,
  graphFollowTarget,
  graphNodeVisible,
  graphOffsetOf,
  graphScrollFromThumbDrag,
  graphScrollFromWheel,
  graphScrollMax,
  graphThumbLeft,
  graphThumbWidth
} from '../logic/graph-scroll.mjs'
import { pagingLabel } from '../logic/scroll-window.mjs'
import { fitTableWidths, graphWidthFloorOf, MIN_WIDTHS } from '../logic/table-metrics.mjs'
import { GraphCell } from './GraphCell'
import { RefsCell } from './RefsCell'

/** Fixed column ids carrying a width (message grows unless fitted or dragged). */
type ColId = 'refs' | 'message' | 'author' | 'datetime' | 'sha' | 'changes'

/** One header column id (the graph column resizes too, but carries no metric width). */
type HeadColId = ColId | 'graph'

/** Column ids the visibility toggle knows (the changes column is the only toggleable one). */
type ToggleColId = 'changes'

/** Every header column in render order (the resize-handle set). */
const HEAD_COLS: ReadonlyArray<HeadColId> = ['refs', 'graph', 'message', 'author', 'datetime', 'sha', 'changes']

/** CommitTable props. */
export interface CommitTableProps {
  lines: GlyphLine[]
  scene: Scene
  rowsBySha: Map<string, TableRowVM>
  /** Effective column widths (px); message is the fitted width or null while it grows. */
  widths: Record<Exclude<ColId, 'message'>, number> & { message: number | null }
  /** Rendered graph column width (lane content width or a finite drag override, floored at 24px). */
  graphWidth: number
  /** Lane content width of the graph column: the scroll range and centering reference. */
  graphContentWidth: number
  /** Scroll container of the upper region (vertical scrolling drives the graph auto-follow). */
  viewportRef: RefObject<HTMLDivElement | null>
  selectedSha: string | null
  /** Focused branch tip (the highlighted row); null without a concrete branch focus. */
  focusSha: string | null
  /** Rows outside the focused branch lane; null disables dimming (no branch focus). */
  dimmedShas: Set<string> | null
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
  visibleColumns: { changes: boolean }
  /** Changes-cell tooltip words (localized 'files changed' unit and separator). */
  changesTitleWords: { unit: string; gap: string }
  /** Locale-resolved labels. */
  labels: {
    columns: Record<ColId | 'graph', string>
    colFit: string
    laneTier: string
    graphScroll: string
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
  /** Handle double press: fit the column left of the handle at once (no name-press pairing). */
  onColFitNow: (colId: HeadColId) => void
  /** Column-visibility toggle (the columns menu's one item). */
  onToggleColumn: (colId: ToggleColId) => void
  /** Header context-menu request with viewport coordinates (the caller anchors its menu). */
  onOpenColumnsMenu: (x: number, y: number) => void
  /** Commit row context-menu request: select the row and anchor its menu at the pointer. */
  onRowContextMenu: (sha: string, x: number, y: number) => void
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
      return width === null ? 'minmax(0, 1fr)' : `${width}px`
    })
    .join(' ')
}

/** Scene row of one glyph line (the scene and line arrays share the index). */
function sceneRowOf(scene: Scene, index: number): SceneRow {
  return scene.rows[index]
}

/**
 * Commit table: header (fit gestures + resize handles) + glyph lines + scroll-window status footer.
 */
export function CommitTable(props: CommitTableProps) {
  /** Active resize gesture: column, pointer origin, starting width and the column floor. */
  const dragRef = useRef<{ colId: HeadColId; startX: number; startWidth: number; minPx: number } | null>(null)
  /** Live drag width; the table renders it until pointerup commits or pointercancel discards. */
  const [preview, setPreview] = useState<{ colId: HeadColId; width: number } | null>(null)
  /** Root node: the native wheel listener pans the graph on wheel over a graph cell. */
  const rootRef = useRef<HTMLDivElement | null>(null)
  /** Graph column horizontal scroll position (px); every row derives its offset from this one state. */
  const [graphScroll, setGraphScroll] = useState(0)
  /** Latest clamped scroll position, mirror for the animation callbacks outside the render. */
  const graphScrollRef = useRef(0)
  /** Pending auto-follow animation frame; null while no animation runs. */
  const followRafRef = useRef<number | null>(null)
  /** Row sha the last follow animation targeted; null while none (manual input clears it). */
  const followShaRef = useRef<string | null>(null)
  /** Pending scroll-coalescing frame of the vertical scroll listener; null while idle. */
  const scrollRafRef = useRef<number | null>(null)
  /** Row index of the last anchor row (the row crossing the viewport's quarter line); the next scroll adjusts from it instead of scanning all. */
  const firstRowIndexRef = useRef(0)
  /** Line index of every rendered row sha (the anchor row maps to its scene row). */
  const lineIndexBySha = useMemo(() => {
    const map = new Map<string, number>()
    props.lines.forEach((line, index) => {
      if (line.sha !== undefined) {
        map.set(line.sha, index)
      }
    })
    return map
  }, [props.lines])
  /** Thumb drag record: pointer origin and the scroll position at pointerdown. */
  const thumbDragRef = useRef<{ startX: number; startScroll: number } | null>(null)
  // A panel unmount mid-drag must not leave the body cursor stuck on col-resize
  useEffect(() => () => document.body.classList.remove('col-resizing'), [])
  // Nor may it leave the body in the graph-scrolling state
  useEffect(() => () => document.body.classList.remove('graph-scrolling'), [])
  /** Width of the header cell a handle belongs to (its live rendered width). */
  const cellWidthOf = (handle: HTMLElement): number => handle.parentElement!.getBoundingClientRect().width
  /** Floor of one column: the graph column narrows to its content-width floor, the rest to theirs. */
  const minWidthOf = (colId: HeadColId): number =>
    colId === 'graph' ? graphWidthFloorOf(props.graphContentWidth) : MIN_WIDTHS[colId]
  const [available, setAvailable] = useState(Infinity)
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const measure = () => setAvailable(root.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [props.loading, props.empty])
  const { changes, ...fixed } = props.widths
  const widths = fitTableWidths(available, {
    ...fixed,
    graph: props.graphWidth,
    ...(props.visibleColumns.changes ? { changes } : {}),
    ...(preview && { [preview.colId]: preview.width })
  }, preview?.colId)
  const graphWidth = widths.graph
  const visibleCols = HEAD_COLS.filter((col) => col in widths)
  const template = { gridTemplateColumns: gridTemplate(visibleCols, (col) => widths[col] ?? null) }
  /** Horizontal scroll range of the graph content inside the rendered column (0 while it fits). */
  const graphMaxScroll = graphScrollMax(props.graphContentWidth, graphWidth)
  /** Clamped scroll position: a narrower content width shrinks the range and pulls the value in. */
  const graphScrollLeft = Math.min(graphScroll, graphMaxScroll)
  /** translateX shared by every row: centered while it fits, slid left once the content overflows. */
  const graphOffset = graphOffsetOf(props.graphContentWidth, graphWidth, graphScrollLeft)
  /** Scrollbar thumb geometry; the track spans exactly the rendered graph column. */
  const thumbWidth = graphThumbWidth(graphWidth, props.graphContentWidth, graphWidth)
  const thumbLeft = graphThumbLeft(graphWidth, thumbWidth, graphScrollLeft, graphMaxScroll)
  // The animation callbacks run outside the render, so they read the latest clamped value here.
  graphScrollRef.current = graphScrollLeft
  /**
   * Latest render values the follow callback reads outside the scroll effect: the scene, the
   * rendered graph width, its scroll range and the row-sha → line-index map. They are refreshed on
   * every render, so an unrelated re-render (a new palette/scene object) never has to rebuild the
   * scroll listener and interrupt a running animation.
   */
  const followRenderRef = useRef({ scene: props.scene, graphWidth, graphMaxScroll, lineIndexBySha })
  followRenderRef.current = { scene: props.scene, graphWidth, graphMaxScroll, lineIndexBySha }

  // A new row set invalidates the remembered anchor-row index; the next scroll rescans from the
  // first row again. The scroll listener itself stays untouched (row changes are not scrolls).
  useEffect(() => {
    firstRowIndexRef.current = 0
  }, [props.lines])

  /** Cancel the pending auto-follow animation frame and forget its target row (manual input or unmount). */
  function cancelFollow(): void {
    if (followRafRef.current !== null) {
      cancelAnimationFrame(followRafRef.current)
      followRafRef.current = null
    }
    followShaRef.current = null
  }

  /** Ease the graph scroll from its current value to the target row's centered target. */
  function startFollow(target: number, sha: string): void {
    cancelFollow()
    followShaRef.current = sha
    const from = graphScrollRef.current
    const startedAt = performance.now()
    const step = (now: number): void => {
      const progress = Math.min((now - startedAt) / GRAPH_FOLLOW_MS, 1)
      setGraphScroll(from + (target - from) * graphEaseOut(progress))
      followRafRef.current = progress < 1 ? requestAnimationFrame(step) : null
    }
    followRafRef.current = requestAnimationFrame(step)
  }

  /**
   * Follow the anchor row: the first row whose bottom crosses the viewport's quarter line
   * (graphAnchorLine). The load compensation keeps its own top-edge rule (App.recordAnchor) — the
   * follow row and the compensated row are no longer the same row, so neither may be re-used for the
   * other. Map its sha to the scene node and pan the graph when that node is clipped out of the
   * column. A state without overflow, rows or a node circle simply has nothing to follow.
   */
  function followAnchorRow(): void {
    const viewport = props.viewportRef.current
    const table = rootRef.current
    const { scene, graphWidth: currentGraphWidth, graphMaxScroll: currentMaxScroll, lineIndexBySha: currentLineIndexBySha } =
      followRenderRef.current
    if (viewport === null || table === null || currentMaxScroll <= 0) {
      return
    }
    const rowNodes = Array.from(table.querySelectorAll<HTMLElement>('[data-row-sha]'))
    if (rowNodes.length === 0) {
      return
    }
    const anchorLine = graphAnchorLine(viewport.getBoundingClientRect().top, viewport.clientHeight)
    let index = Math.min(Math.max(firstRowIndexRef.current, 0), rowNodes.length - 1)
    // Adjust from the previously hit row: a scroll usually moves by a few rows, so neither loop
    // rescans the whole table.
    while (index > 0 && rowNodes[index - 1].getBoundingClientRect().bottom > anchorLine) {
      index -= 1
    }
    while (index < rowNodes.length - 1 && rowNodes[index].getBoundingClientRect().bottom <= anchorLine) {
      index += 1
    }
    firstRowIndexRef.current = index
    if (rowNodes[index].getBoundingClientRect().bottom <= anchorLine) {
      return
    }
    const sha = rowNodes[index].dataset.rowSha
    if (sha === undefined) {
      return
    }
    const lineIndex = currentLineIndexBySha.get(sha)
    const circle = lineIndex === undefined ? undefined : sceneRowOf(scene, lineIndex).circles[0]
    if (circle === undefined) {
      return
    }
    const extent = circle.r + (circle.stroke === null ? 0 : SCENE_GEOMETRY.ringStrokeWidth / 2)
    if (graphNodeVisible(circle.cx, graphScrollRef.current, currentGraphWidth, extent)) {
      // The new anchor node already fits: an animation started for another row would keep moving
      // toward that row's center and clip this node, so it is dropped; the same row's animation
      // may run on and settle at the column center.
      if (followShaRef.current !== sha) {
        cancelFollow()
      }
      return
    }
    // The same row's animation already heads for the same target: restarting it on every scroll
    // frame would keep resetting the ease-out start.
    if (followShaRef.current === sha && followRafRef.current !== null) {
      return
    }
    startFollow(graphFollowTarget(circle.cx, currentGraphWidth, currentMaxScroll), sha)
  }

  // Vertical scrolling drives the follow: coalesce scroll events into one rAF measurement per frame
  // and drop the listener, the coalescing frame and any running animation when the scroll range
  // changes, a loading/empty state replaces the table, or the table unmounts. The follow reads the
  // current scene/width through followRenderRef, so a plain re-render with new object identities
  // never tears the listener down (nor cancels the animation in flight).
  useEffect(() => {
    const viewport = props.viewportRef.current
    if (viewport === null || graphMaxScroll <= 0 || props.loading || props.empty) {
      return
    }
    const onScroll = (): void => {
      if (scrollRafRef.current !== null) {
        return
      }
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null
        followAnchorRow()
      })
    }
    viewport.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      viewport.removeEventListener('scroll', onScroll)
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = null
      }
      cancelFollow()
    }
    // followAnchorRow reads the render values through followRenderRef and the scroll position through
    // graphScrollRef, so only the listener's own preconditions belong in the dependencies.
  }, [props.viewportRef, graphMaxScroll, props.loading, props.empty])
  // Wheel over a graph cell pans the graph horizontally instead of scrolling the list; the native
  // listener must be non-passive to preventDefault and is rebuilt when the scroll range changes.
  useEffect(() => {
    const node = rootRef.current
    if (node === null || graphMaxScroll <= 0) {
      return
    }
    const onWheel = (event: WheelEvent): void => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('.graph-cell') === null) {
        return
      }
      event.preventDefault()
      cancelFollow()
      const delta = event.deltaX !== 0 ? event.deltaX : event.deltaY
      setGraphScroll((current) => graphScrollFromWheel(Math.min(current, graphMaxScroll), delta, graphMaxScroll))
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [graphMaxScroll])

  /** End the gesture: clear the preview, the drag record and the body cursor class. */
  function finishDrag(): void {
    dragRef.current = null
    setPreview(null)
    document.body.classList.remove('col-resizing')
  }

  /** Thumb pointerdown: capture the pointer and record the drag origin (manual input wins). */
  function onThumbPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    cancelFollow()
    event.currentTarget.setPointerCapture(event.pointerId)
    thumbDragRef.current = { startX: event.clientX, startScroll: graphScrollLeft }
    document.body.classList.add('graph-scrolling')
  }

  /** Thumb pointermove: map the pointer delta onto the scroll range. */
  function onThumbPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const drag = thumbDragRef.current
    if (drag === null) {
      return
    }
    cancelFollow()
    setGraphScroll(
      graphScrollFromThumbDrag(drag.startScroll, event.clientX - drag.startX, graphWidth, thumbWidth, graphMaxScroll)
    )
  }

  /** Thumb pointer release/cancel: end the gesture and drop the body class. */
  function finishThumbDrag(): void {
    thumbDragRef.current = null
    document.body.classList.remove('graph-scrolling')
  }

  /** Thumb arrow keys pan by the resize step (the graph column's keyboard path). */
  function onThumbKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return
    }
    event.preventDefault()
    cancelFollow()
    const step = event.key === 'ArrowRight' ? RESIZE_KEY_STEP_PX : -RESIZE_KEY_STEP_PX
    setGraphScroll(graphScrollFromWheel(graphScrollLeft, step, graphMaxScroll))
  }

  /** Pointer press on a handle: capture the pointer and record the gesture origin. */
  function onHandlePointerDown(colId: HeadColId, event: ReactPointerEvent<HTMLSpanElement>): void {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      colId,
      startX: event.clientX,
      startWidth: cellWidthOf(event.currentTarget),
      minPx: minWidthOf(colId)
    }
    document.body.classList.add('col-resizing')
  }

  /** Pointer move: show the clamped preview width of the dragged column. */
  function onHandlePointerMove(colId: HeadColId, event: ReactPointerEvent<HTMLSpanElement>): void {
    const drag = dragRef.current
    if (drag === null || drag.colId !== colId) {
      return
    }
    setPreview({ colId, width: resizeWidth(drag.startWidth, event.clientX - drag.startX, drag.minPx) })
  }

  /** Pointer release: commit the final width through the caller (persisted by the controller). */
  function onHandlePointerUp(colId: HeadColId, event: ReactPointerEvent<HTMLSpanElement>): void {
    const drag = dragRef.current
    if (drag === null || drag.colId !== colId) {
      return
    }
    const width = resizeWidth(drag.startWidth, event.clientX - drag.startX, drag.minPx)
    finishDrag()
    if (event.clientX !== drag.startX) {
      // A press without movement is not a drag: it must not pin the column to the preset width
      props.onColResize(colId, width)
    }
  }

  /** Pointer cancel: discard the preview without writing a width. */
  function onHandlePointerCancel(colId: HeadColId): void {
    if (dragRef.current?.colId === colId) {
      finishDrag()
    }
  }

  /** Arrow keys resize by the fixed step and commit at once (keyboard-only path). */
  function onHandleKeyDown(colId: HeadColId, event: ReactKeyboardEvent<HTMLSpanElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return
    }
    event.preventDefault()
    const step = event.key === 'ArrowRight' ? RESIZE_KEY_STEP_PX : -RESIZE_KEY_STEP_PX
    const width = resizeWidth(cellWidthOf(event.currentTarget), step, minWidthOf(colId))
    props.onColResize(colId, width)
  }

  /**
   * Handle double press: the separator on a column's right edge fits that column's LEFT neighbour
   * at once (the first column's handle has none). It never enters the column-name pairing state.
   */
  function onHandleDoubleClick(colId: HeadColId): void {
    const left = leftColumnOf(visibleCols, colId)
    if (left !== null) {
      props.onColFitNow(left)
    }
  }

  if (props.loading) {
    return <div className="table-state">{props.labels.loading}</div>
  }
  if (props.empty) {
    return (
      <div className="table-state">
        <strong>{props.emptyTitle}</strong>
        <span>{props.emptyDesc}</span>
      </div>
    )
  }
  /** Footer status of the scroll window (older load in flight / end of history / nothing). */
  const footerText = pagingLabel({
    loadingKind: props.loadingKind,
    hasMoreOlder: props.hasMoreOlder,
    loadingLabel: props.labels.loading,
    allLoadedLabel: props.labels.allLoaded
  })
  return (
    <div className="commit-table" ref={rootRef}>
      <div
        className="table-head"
        style={template}
        onContextMenu={(event) => {
          event.preventDefault()
          props.onOpenColumnsMenu(event.clientX, event.clientY)
        }}
      >
        {visibleCols.map((col) => (
          <div key={col} className={col === 'refs' ? 'col-head col-head-refs' : 'col-head'}>
            <button
              type="button"
              className="col-name"
              title={col === 'graph' ? props.labels.laneTier : props.labels.colFit}
              onClick={() => props.onColFitPress(col)}
            >
              {props.labels.columns[col]}
            </button>
            <span
              className="col-resize"
              role="separator"
              aria-orientation="vertical"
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
      {props.lines.map((line, index) => {
        const row = props.rowsBySha.get(line.sha ?? '')
        if (!row) {
          return null
        }
        const refs = props.refsViewOf(row)
        const selected = props.selectedSha === row.sha
        const highlighted = props.focusSha === row.sha
        const dimmed = props.dimmedShas?.has(row.sha) === true
        const expanded = props.expandedRefsSha === row.sha
        const changesText = changesTextOf(row)
        const changesTitle = changesTitleOf(row, props.changesTitleWords)
        const link = props.refsLinkOfRow(row)
        const rowStyle: CSSProperties =
          link === null
            ? template
            : { ...template, ...props.refsLinkStyleOf(row, props.laneColorOfRow(index)) }
        const className = `table-row${row.kind === 'wip' ? ' wip' : ''}${selected ? ' selected' : ''}${highlighted ? ' highlighted' : ''}${dimmed ? ' dimmed' : ''}`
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
                      onMorePress={() => props.onToggleRefsExpand(row.sha)}
                    />
                  )
                }
                if (col === 'graph') {
                  return (
                    <span key={col} className="graph-cell">
                      <GraphCell
                        row={sceneRowOf(props.scene, index)}
                        width={props.graphContentWidth}
                        offset={graphOffset}
                        columnWidth={graphWidth}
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
      {footerText === null ? null : (
        <div className="paging">
          <span className="muted">{footerText}</span>
        </div>
      )}
      {graphMaxScroll > 0 ? (
        // Zero-height overlay on the header/row grid template: the track spans exactly the graph
        // column and sticks to the scroll body's bottom edge without taking a row of its own.
        <div className="graph-scrollbar" style={template}>
          {visibleCols.map((col) =>
            col === 'graph' ? (
              <div key={col} className="graph-scrollbar-cell">
                <div className="graph-scrollbar-track">
                  <div
                    className="graph-scrollbar-thumb"
                    role="scrollbar"
                    aria-orientation="horizontal"
                    aria-valuemin={0}
                    aria-valuemax={graphMaxScroll}
                    aria-valuenow={graphScrollLeft}
                    aria-label={props.labels.graphScroll}
                    tabIndex={0}
                    style={{ width: thumbWidth, left: thumbLeft }}
                    onPointerDown={onThumbPointerDown}
                    onPointerMove={onThumbPointerMove}
                    onPointerUp={finishThumbDrag}
                    onPointerCancel={finishThumbDrag}
                    onKeyDown={onThumbKeyDown}
                  />
                </div>
              </div>
            ) : (
              <span key={col} />
            )
          )}
        </div>
      ) : null}
    </div>
  )
}
