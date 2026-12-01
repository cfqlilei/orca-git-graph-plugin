// CMP-007 App: the panel skeleton — toolbar, notices, upper commit table (collapsible) and the
// lower change region. Every async flow goes through the controller; this file only wires props and
// computes the render-time selections (scene, rows, widths, labels). It also owns the columns-menu
// anchor: both triggers (header context menu, toolbar button) open this one menu.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { UIEvent as ReactUIEvent } from 'react'
import type { PanelController } from './controller.mjs'
import type { PanelState } from '../state/store.mjs'
import type { TableRowVM } from '../state/rows.mjs'
import { rowsOf } from '../state/rows.mjs'
import { buildGlyphLines, LANE_TIERS, laneTierGeometry, layoutLanes, laneOfSha } from '../logic/lane-layout.mjs'
import { laneColorOf, paletteFor, LANE_PALETTE_SIZE } from '../graph/palette.mjs'
import { sceneOf } from '../graph/scene.mjs'
import { fullRefsOf, primaryRefOf } from '../logic/refs-cell.mjs'
import { WIDTH_PRESETS } from '../logic/table-metrics.mjs'
import { nearBottom, nearTop, shouldFill } from '../logic/scroll-window.mjs'
import { canPrepend, CAP_ROWS, spanOf, windowStartOf } from '../logic/window.mjs'
import { repoOptionLabel, statLine, stringsFor } from '../i18n.mjs'
import { buildFileTree } from '../logic/file-tree.mjs'
import {
  branchFocusOf,
  branchLookupOf,
  colWidthOf,
  filterRowsBySearch,
  graphContentWidth,
  graphWidthOf,
  layoutInputOf,
  refsCellOf,
  refsLinkOf,
  wipVisibleOf
} from '../state/select.mjs'
import { compileSearch } from '../logic/search-matcher.mjs'
import { RepoBar } from './RepoBar'
import { CommitTable } from './CommitTable'
import { ColumnsMenu } from './ColumnsMenu'
import { LowerRegion } from './LowerRegion'
import { WorkspaceLocation } from './WorkspaceLocation'

/** App props: one state snapshot plus the controller actions. */
export interface AppProps {
  state: PanelState
  controller: PanelController
  locale: string
}

/** Error copy per classified kind (hostTooOld explains the upgrade path instead of a retry). */
function errorTextOf(kind: string, detail: string, t: ReturnType<typeof stringsFor>): { title: string; body: string; retry: boolean } {
  if (kind === 'noContext') {
    return { title: t.ui.noContext, body: t.ui.noContext, retry: true }
  }
  if (kind === 'hostTooOld') {
    return { title: t.ui.hostTooOldTitle, body: t.ui.hostTooOldDesc, retry: false }
  }
  if (kind === 'hostUnavailable') {
    return { title: t.ui.hostUnavailableTitle, body: t.ui.hostUnavailableDesc, retry: true }
  }
  return { title: t.ui.readFailedTitle, body: detail, retry: true }
}

/**
 * Panel root: renders the toolbar, notices and both regions from one state snapshot.
 */
export function App(props: AppProps) {
  const { state, controller, locale } = props
  const t = stringsFor(locale)
  /** Open columns menu anchor (viewport coordinates); null while the menu is closed. */
  const [columnsMenu, setColumnsMenu] = useState<{ x: number; y: number } | null>(null)
  const theme = paletteFor(state.theme)
  const compiled = useMemo(
    () => compileSearch(state.search, { caseSensitive: state.caseSensitive, regex: state.regexOn }),
    [state.search, state.caseSensitive, state.regexOn]
  )
  const headSha = state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null
  // Branch focus is derived from the one branch-filter source (no second focus state): a concrete
  // branch focuses its tip, 'all'/'current' focus nothing.
  const focus = branchFocusOf(state.branchFilter, state.branchList)
  // The WIP row only rides a window that still contains the newest page (REQ-008); a concrete
  // branch window is anchored at that branch's tip, so the working tree has no row there.
  const wipVisible = windowStartOf(state.blocks) === 0 && wipVisibleOf(state.wip, headSha, state.branchFilter)
  const flow = useMemo(() => layoutInputOf(state.commits, { wipVisible, headSha }), [state.commits, wipVisible, headSha])
  const geo = laneTierGeometry(state.laneTier)
  const layout = useMemo(
    () => layoutLanes(flow, { paletteSize: LANE_PALETTE_SIZE, seed: state.windowSeed ?? undefined }),
    [flow, state.windowSeed]
  )
  const glyph = useMemo(() => buildGlyphLines(flow, layout, { wipSha: 'WIP' }), [flow, layout])
  // Lane color of one rendered line: the node circle color of that row — every row's connector and
  // badge border read it, so badge, line and node stay one color chain.
  const laneColorOfRow = (index: number): string => laneColorOf(theme, layout.items[index]?.laneIndex ?? 0)
  // Focus lane: the tip's lane while the focused row is inside the window, otherwise no focus.
  const focusLane = focus === null ? null : laneOfSha(layout, focus.sha)
  const scene = useMemo(
    () => sceneOf(glyph.lines, geo, theme, { dimExceptLane: focusLane ?? undefined }),
    [glyph, geo, theme, focusLane]
  )
  // Rows outside the focused lane dim while a branch focus is active (null = no dimming).
  const dimmedShas = useMemo(
    () =>
      focusLane === null
        ? null
        : new Set(layout.items.filter((item) => item.laneIndex !== focusLane).map((item) => item.sha)),
    [focusLane, layout]
  )
  const rows = useMemo(
    () =>
      rowsOf(state.commits, {
        headSha,
        repoBranch: state.repos.find((repo) => repo.key === state.repoKey)?.branch ?? null,
        wip: state.wip,
        wipVisible,
        wipLabel: t.ui.wipRowMessage
      }),
    [state.commits, headSha, state.repos, state.repoKey, state.wip, wipVisible, t]
  )
  const rowsBySha = useMemo(() => new Map(rows.map((row) => [row.sha, row])), [rows])
  const displayRows = useMemo(() => {
    const filtered = filterRowsBySearch(rows, compiled)
    return new Map(filtered.map((row) => [row.sha, row]))
  }, [rows, compiled])
  // One branch lookup per branch list feeds both the ref classification and the badge icons
  const branchLookup = useMemo(() => branchLookupOf(state.branchList), [state.branchList])
  const refsViewOf = useMemo(() => (row: TableRowVM) => refsCellOf(row, branchLookup), [branchLookup])
  const refsLinkOfRow = useMemo(
    () => (row: TableRowVM) => refsLinkOf(row, branchLookup.names),
    [branchLookup]
  )
  const widthScale = (WIDTH_PRESETS as Record<string, number>)[state.widthPreset] ?? 1
  const widths = {
    refs: state.colWidths.refs ?? colWidthOf({}, 'refs', widthScale),
    message: state.colWidths.message ?? null,
    author: state.colWidths.author ?? colWidthOf({}, 'author', widthScale),
    datetime: state.colWidths.datetime ?? colWidthOf({}, 'datetime', widthScale),
    sha: state.colWidths.sha ?? colWidthOf({}, 'sha', widthScale),
    changes: state.colWidths.changes ?? colWidthOf({}, 'changes', widthScale)
  }
  const contentWidth = graphContentWidth(scene.laneCount, geo.slotPx)
  const graphWidth = graphWidthOf(scene.laneCount, geo.slotPx, state.colWidths.graph)
  const treeNodes = useMemo(() => buildFileTree(state.files.files), [state.files.files])
  const err = state.error
  const stats =
    state.files.status === 'ready' && state.files.summary !== null
      ? statLine(locale, state.files.files.length, state.files.summary.add, state.files.summary.mod, state.files.summary.del)
      : ''
  /** Expanded refs list: every ref beyond the primary badge with its dot tone. */
  const expandedRefsOf = (row: TableRowVM) =>
    fullRefsOf(row.refs, branchLookup.names).map((full) => ({
      label: full,
      tone: primaryRefOf([full], branchLookup.names)?.tone ?? 'neutral'
    }))
  /** Upper table scroll container (edge-triggered block loads and the anchor-row measurements). */
  const upperBodyRef = useRef<HTMLDivElement | null>(null)
  /**
   * First visible row recorded before a block load: its sha, viewport top and the container
   * scrollTop at that moment (null while none). The scrollTop baseline is the reference for the
   * user's own scrolling while the block is in flight.
   */
  const anchorRef = useRef<{ sha: string; top: number; scrollTop: number } | null>(null)

  /**
   * Record the first row visible at the container top before a block load changes the rows above
   * it. The same anchor serves an append (a top clip removes rows above it) and a prepend (rows are
   * inserted above it); a plain append keeps it in place (zero delta).
   */
  function recordAnchor(el: HTMLDivElement): void {
    const containerTop = el.getBoundingClientRect().top
    for (const row of Array.from(el.querySelectorAll<HTMLElement>('[data-row-sha]'))) {
      const rect = row.getBoundingClientRect()
      if (rect.bottom > containerTop && row.dataset.rowSha !== undefined) {
        anchorRef.current = { sha: row.dataset.rowSha, top: rect.top, scrollTop: el.scrollTop }
        return
      }
    }
  }

  useLayoutEffect(() => {
    const el = upperBodyRef.current
    if (el === null) {
      return
    }
    // A block landed (the load kind returned to idle): shift scrollTop by the anchor row's
    // viewport delta so the rows under the viewport keep their position. A failed load keeps the
    // rows unchanged (zero delta); a stale reset whose anchor row is gone drops the record.
    const anchor = anchorRef.current
    if (anchor !== null && state.loadingKind === null) {
      anchorRef.current = null
      const target = el.querySelector<HTMLElement>(`[data-row-sha="${anchor.sha}"]`)
      if (target !== null) {
        // Fold the user's own scrolling during the request into the shift: the anchor moved by the
        // row delta plus that scroll, so a plain append under an in-flight scroll is not undone.
        el.scrollTop += target.getBoundingClientRect().top - anchor.top + (el.scrollTop - anchor.scrollTop)
      }
    }
    // Content shorter than one screen: chain one older block per landed response until the screen
    // fills, the history ends or the window cap stops the requests (REQ-007). A reset load owns the
    // table (its skeleton is shorter than the container), so it never chains here.
    if (
      !state.loading &&
      shouldFill({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        hasMoreOlder: state.hasMoreOlder,
        loadingKind: state.loadingKind,
        atCap: spanOf(state.blocks) >= CAP_ROWS
      })
    ) {
      void controller.loadOlderBlock()
    }
  }, [state.blocks, state.loadingKind, state.hasMoreOlder, state.loading, controller])

  /** Edge-triggered block loads: near the bottom appends older rows, near the top prepends newer. */
  function onUpperScroll(event: ReactUIEvent<HTMLDivElement>): void {
    if (state.loading) {
      return
    }
    const el = event.currentTarget
    if (nearBottom(el)) {
      // These guards mirror the controller's: they decide whether a request will start, so the
      // anchor is only recorded for a load that will actually land.
      if (state.hasMoreOlder && state.loadingKind === null) {
        recordAnchor(el)
        void controller.loadOlderBlock()
      }
      return
    }
    if (nearTop(el) && canPrepend(state.blocks) && state.loadingKind === null) {
      recordAnchor(el)
      void controller.loadNewerBlock()
    }
  }

  return (
    <div className="panel">
      <RepoBar
        locale={locale}
        repos={state.repos}
        repoKey={state.repoKey}
        branches={state.branchList}
        branchFilter={state.branchFilter}
        loading={state.loading}
        search={state.search}
        searchInvalid={!compiled.ok}
        caseSensitive={state.caseSensitive}
        regexOn={state.regexOn}
        widthPreset={state.widthPreset}
        labels={{
          repoSelect: t.ui.repoSelectLabel,
          branchSelect: t.ui.branchSelectLabel,
          branchAll: t.ui.branchAll,
          branchCurrent: t.ui.branchCurrent,
          optionSearchPlaceholder: t.ui.optionSearchPlaceholder,
          optionNoMatch: t.ui.optionNoMatch,
          refresh: t.ui.refreshLabel,
          searchLabel: t.ui.searchLabel,
          searchPlaceholder: t.ui.searchPlaceholder,
          caseToggle: t.ui.caseToggle,
          caseToggleLabel: t.ui.caseToggleLabel,
          regexToggle: t.ui.regexToggle,
          regexToggleLabel: t.ui.regexToggleLabel,
          widthPreset: t.ui.widthPresetLabel,
          widthCompact: t.ui.widthCompact,
          widthNormal: t.ui.widthNormal,
          widthWide: t.ui.widthWide,
          resetWidths: t.ui.resetWidths,
          columnsMenu: t.ui.columnsMenuTitle
        }}
        repoLabelOf={(repo) => repoOptionLabel(locale, repo.name, repo.relPath)}
        onRepoChange={(key) => void controller.switchRepo(key)}
        onBranchChange={(branch) => void controller.switchBranch(branch)}
        onRefresh={() => void controller.loadAll()}
        onSearchChange={(value) => controller.searchInput(value)}
        onCaseToggle={() => controller.caseToggle()}
        onRegexToggle={() => controller.regexToggle()}
        onWidthPresetChange={(preset) => void controller.setWidthPreset(preset)}
        onResetWidths={() => void controller.resetColWidths()}
        onColumnsMenu={(x, y) => setColumnsMenu({ x, y })}
      />
      {columnsMenu !== null ? (
        <ColumnsMenu
          x={columnsMenu.x}
          y={columnsMenu.y}
          changesVisible={state.visibleColumns.changes}
          labels={{ title: t.ui.columnsMenuTitle, showChanges: t.ui.showChangesColumn }}
          onToggleChanges={() => {
            setColumnsMenu(null)
            void controller.toggleColumn('changes')
          }}
          onClose={() => setColumnsMenu(null)}
        />
      ) : null}
      {state.revealedSha !== null ? (
        <div className="notice accent">
          <strong>{t.ui.shaRevealLabel}</strong>
          <span>{state.revealedSha}</span>
          <button type="button" className="notice-dismiss" onClick={() => controller.dismissShaReveal()}>
            {t.ui.dismiss}
          </button>
        </div>
      ) : null}
      {!compiled.ok ? (
        <div className="notice danger">
          <strong>{`${t.ui.searchInvalidPrefix}${compiled.error}`}</strong>
          <span>{t.ui.noSearchResultDesc}</span>
        </div>
      ) : null}
      {state.prefWarning !== null ? (
        <div className="notice warning">
          <strong>{t.ui.prefSaveWarningTitle}</strong>
          <span>{state.prefWarning}</span>
        </div>
      ) : null}
      {err !== null
        ? (() => {
            const copy = errorTextOf(err.kind, err.detail, t)
            return (
              <div className="notice danger">
                <strong>{copy.title}</strong>
                <span>{copy.body}</span>
                {copy.retry ? (
                  <button type="button" onClick={() => void controller.loadAll()}>
                    {t.ui.retry}
                  </button>
                ) : null}
              </div>
            )
          })()
        : null}
      <main className={state.upperCollapsed ? 'main upper-collapsed' : 'main'}>
        <section className={state.upperCollapsed ? 'upper-region collapsed' : 'upper-region'}>
          <header className="region-head">
            <button
              type="button"
              className="icon-button"
              title={state.upperCollapsed ? t.ui.upperExpandLabel : t.ui.upperCollapseLabel}
              aria-label={state.upperCollapsed ? t.ui.upperExpandLabel : t.ui.upperCollapseLabel}
              aria-expanded={!state.upperCollapsed}
              onClick={() => void controller.toggleUpperCollapsed()}
            >
              {state.upperCollapsed ? '▸' : '▾'}
            </button>
            <strong>{t.ui.upperRegionTitle.replace('{repo}', state.repos.find((repo) => repo.key === state.repoKey)?.name ?? '–')}</strong>
            {state.loadingKind === 'newer' ? <span className="muted">{t.ui.loading}</span> : null}
          </header>
          {state.upperCollapsed ? null : (
            <div className="upper-body" ref={upperBodyRef} onScroll={onUpperScroll}>
              {state.folderWorkspace ? (
                <div className="table-state">
                  <strong>{t.ui.notGitTitle}</strong>
                  <span>{t.ui.notGitDesc}</span>
                </div>
              ) : state.repos.length === 0 && !state.loading ? (
                <div className="table-state">
                  <strong>{t.ui.noReposTitle}</strong>
                  <span>{t.ui.noReposDesc}</span>
                </div>
              ) : (
                <CommitTable
                  lines={glyph.lines}
                  scene={scene}
                  rowsBySha={displayRows}
                  widths={widths}
                  graphWidth={graphWidth}
                  graphContentWidth={contentWidth}
                  viewportRef={upperBodyRef}
                  selectedSha={state.selectedSha}
                  focusSha={focus?.sha ?? null}
                  dimmedShas={dimmedShas}
                  expandedRefsSha={state.expandedRefsSha}
                  loading={state.loading}
                  loadingKind={state.loadingKind}
                  hasMoreOlder={state.hasMoreOlder}
                  empty={state.repos.length > 0 && displayRows.size === 0}
                  emptyTitle={compiled.ok && compiled.text !== '' ? t.ui.noSearchResultTitle : t.ui.emptyCommitsTitle}
                  emptyDesc={compiled.ok && compiled.text !== '' ? t.ui.noSearchResultDesc : t.ui.emptyCommitsDesc}
                  visibleColumns={state.visibleColumns}
                  changesTitleWords={{ unit: t.ui.filesChangedUnit, gap: t.ui.changesTitleGap }}
                  labels={{
                    columns: t.columns,
                    colFit: t.ui.colFitLabel,
                    laneTier: t.ui.laneTierLabel,
                    graphScroll: t.ui.graphScroll,
                    resizeHandle: t.ui.resizeHandle,
                    refsMore: t.ui.refsMoreLabel,
                    refsPushed: t.ui.refsPushedLabel,
                    refsHead: t.ui.refsHeadLabel,
                    refsWorktree: t.ui.refsWorktreeLabel,
                    wipBadge: t.ui.wipBadge,
                    loading: t.ui.loading,
                    allLoaded: t.ui.allLoaded
                  }}
                  refsViewOf={refsViewOf}
                  refsLinkOfRow={refsLinkOfRow}
                  laneColorOfRow={laneColorOfRow}
                  expandedRefsOf={expandedRefsOf}
                  onRowSelect={(sha) => void controller.rowPress(sha)}
                  onShaPress={(sha) => void controller.shaPress(sha)}
                  onToggleRefsExpand={(sha) => controller.toggleRefsExpand(sha)}
                  onColFitPress={(col) => {
                    // The paired double press is resolved by the controller's fit gesture state
                    controller.colFitPress(col)
                  }}
                  onColFitNow={(col) => controller.fitColumn(col)}
                  onToggleColumn={(col) => void controller.toggleColumn(col)}
                  onOpenColumnsMenu={(x, y) => setColumnsMenu({ x, y })}
                  onColResize={(colId, width) => void controller.setColWidth(colId, width)}
                />
              )}
            </div>
          )}
        </section>
        {state.repoKey !== null ? (
          <LowerRegion
            collapsed={state.lowerCollapsed}
            selectedSha={state.selectedSha}
            files={state.files}
            treeNodes={treeNodes}
            collapsedDirs={state.collapsedDirs}
            selectedFile={state.selectedFile}
            fileView={state.fileView}
            openError={state.openError}
            statLine={stats}
            labels={{
              title: t.ui.lowerRegionTitle,
              collapse: t.ui.lowerCollapseLabel,
              expand: t.ui.lowerExpandLabel,
              selectedCommit: t.ui.selectedCommitLabel,
              wipRow: t.ui.wipRowMessage,
              loading: t.ui.loading,
              filesLoadFailed: t.ui.filesLoadFailed,
              retry: t.ui.retry,
              noFiles: t.ui.noFilesDesc,
              fileViewLabel: t.ui.fileViewLabel,
              fileViewTree: t.ui.fileViewTree,
              fileViewList: t.ui.fileViewList,
              binary: t.ui.fileBinary,
              openDiffFailed: t.ui.openDiffFailed
            }}
            onToggleCollapsed={() => void controller.toggleLowerCollapsed()}
            onViewChange={(view) => void controller.setFileView(view)}
            onToggleDir={(path) => controller.toggleDir(path)}
            onOpenFile={(file) => {
              const sha = state.selectedSha
              if (sha !== null) {
                void controller.openFileDiff(sha, file.path, file.staged === true)
              }
            }}
            onRetryFiles={() => void controller.retryFiles()}
          />
        ) : null}
      </main>
      <WorkspaceLocation
        path={state.workspacePath}
        remoteUrl={state.remoteUrl}
        // A folder project workspace has a path but no frame workspace id, so the path itself says
        // whether the footer has something to show.
        loading={state.workspacePath === null}
        labels={{
          loading: t.ui.loading,
          copyPath: t.ui.copyPathLabel,
          copyRemote: t.ui.copyRemoteLabel,
          expand: t.ui.expandRemoteLabel,
          collapse: t.ui.collapseRemoteLabel,
          copied: t.ui.copiedLabel,
          copyFailed: t.ui.copyFailed
        }}
      />
    </div>
  )
}
