// CMP-007 App: the panel skeleton — toolbar, notices, upper commit table (collapsible) and the
// lower change region. Every async flow goes through the controller; this file only wires props and
// computes the render-time selections (scene, rows, widths, labels).
import { ChevronDown, ChevronRight, Copy, GitBranch } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, UIEvent as ReactUIEvent } from 'react'
import type { PanelController } from './controller.mjs'
import type { PanelState } from '../state/store.mjs'
import type { TableRowVM } from '../state/rows.mjs'
import { rowsOf } from '../state/rows.mjs'
import { buildGlyphLines, layoutLanes } from '../logic/lane-layout.mjs'
import { laneColorOf, paletteFor } from '../graph/palette.mjs'
import { sceneOf } from '../graph/scene.mjs'
import { fullRefsOf, primaryRefOf, refsLinkStyleOf } from '../logic/refs-cell.mjs'
import { BASE_WIDTHS } from '../logic/table-metrics.mjs'
import { nearBottom, nearTop, shouldFill } from '../logic/scroll-window.mjs'
import { canPrepend, CAP_ROWS, spanOf, windowStartOf } from '../logic/window.mjs'
import { repoOptionLabel, statLine, stringsFor } from '../i18n.mjs'
import { buildFileTree } from '../logic/file-tree.mjs'
import type { FileEntryVM } from '../logic/file-tree.mjs'
import { groupsOf } from '../logic/change-groups.mjs'
import { commitBoxOf } from '../logic/commit-box.mjs'
import type { CommitBoxProps, CommitStatusLine } from './CommitBox'
import {
  branchLookupOf,
  filterRowsBySearch,
  graphWidthOf,
  headShaOf,
  layoutInputOf,
  mainlineShaOf,
  refsCellOf,
  refsLinkOf,
  wipVisibleOf
} from '../state/select.mjs'
import { compileSearch } from '../logic/search-matcher.mjs'
import { rowMenuOf, switchTargetOf } from '../logic/row-menu.mjs'
import { fileMenuOf } from '../logic/file-menu.mjs'
import { rowCopyTextOf } from '../logic/row-copy.mjs'
import { regionHeadMetaOf } from '../logic/region-head.mjs'
import { copyText } from './clipboard.mjs'
import { SearchSelect } from './SearchSelect'
import { filterOptions } from '../logic/option-filter.mjs'
import { RepoBar } from './RepoBar'
import { CommitTable } from './CommitTable'
import { ColumnsMenu } from './ColumnsMenu'
import { RowContextMenu } from './RowContextMenu'
import type { RowMenuItem } from './RowContextMenu'
import { NameDialog } from './NameDialog'
import { ConfirmDialog } from './ConfirmDialog'
import { LowerRegion } from './LowerRegion'
import { RegionSplit } from './RegionSplit'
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
  /** Open commit-row menu (row sha + clicked expanded ref + badge source + viewport anchor); null while closed. */
  const [rowMenu, setRowMenu] = useState<{ sha: string; targetRef: string | null; fromBadge: boolean; x: number; y: number } | null>(null)
  /** Open branch-name dialog; create carries the row's full sha, switch starts empty. */
  const [dialog, setDialog] = useState<{ mode: 'create' | 'switch'; sha: string; error: string } | null>(null)
  /** Pending branch-badge switch confirmation; null while none is shown. */
  const [switchConfirm, setSwitchConfirm] = useState<{ name: string } | null>(null)
  /** Branch-badge switch warning (dirty workspace or host refusal); null while none is shown. */
  const [switchWarning, setSwitchWarning] = useState<{ body: string } | null>(null)
  /** Open WIP file-row menu (row path + area + viewport anchor); null while closed. */
  const [fileMenu, setFileMenu] = useState<{ path: string; area?: 'staged' | 'unstaged' | 'untracked'; x: number; y: number } | null>(null)
  /** Pending discard confirmation of one file row; null while none is shown. */
  const [discardTarget, setDiscardTarget] = useState<{ path: string; untracked: boolean } | null>(null)
  /** WIP commit draft (cleared after a successful commit). */
  const [commitText, setCommitText] = useState('')
  /** Host message generation in flight (kept apart from the controller's write gate). */
  const [commitGenerating, setCommitGenerating] = useState(false)
  /** Commit/generation status line under the commit box; null while none is shown. */
  const [commitStatus, setCommitStatus] = useState<CommitStatusLine | null>(null)
  // The commit result line belongs to the WIP session that produced it: any other selection drops
  // it, so returning to the working-changes row later starts clean.
  useEffect(() => {
    setCommitStatus(null)
  }, [state.selectedSha])
  const theme = useMemo(() => paletteFor(state.theme), [state.theme])
  const compiled = useMemo(() => compileSearch(state.search), [state.search])
  const headSha = headShaOf(state)
  const mainlineSha = mainlineShaOf(state)
  /** Selected repository (the commit-history header and the rows read its checked-out branch). */
  const selectedRepo = state.repos.find((repo) => repo.key === state.repoKey) ?? null
  /** Commit-history header metadata: selected short SHA and current-branch copy facts. */
  const regionHeadMeta = regionHeadMetaOf({
    selectedSha: state.selectedSha,
    repoBranch: selectedRepo?.branch ?? null
  })
  const wipVisible = windowStartOf(state.blocks) === 0 && wipVisibleOf(state.wip, headSha)
  const flow = useMemo(() => layoutInputOf(state.commits, { wipVisible, headSha }), [state.commits, wipVisible, headSha])
  const layout = useMemo(
    () => layoutLanes(flow, { headSha, mainlineSha, upstreamSha: state.upstreamSha, seed: state.windowSeed ?? undefined }),
    [flow, headSha, mainlineSha, state.upstreamSha, state.windowSeed]
  )
  const glyph = useMemo(() => buildGlyphLines(flow, layout, { wipSha: 'WIP', headSha }), [flow, layout, headSha])
  // Lane color of one rendered line: the node circle color of that row — every row's connector and
  // badge border read it, so badge, line and node stay one color chain.
  const laneColorOfRow = (index: number): string => laneColorOf(theme, layout.items[index]?.colorIndex ?? 0)
  const scene = useMemo(() => sceneOf(glyph.lines, theme), [glyph, theme])
  const rows = useMemo(
    () =>
      rowsOf(state.commits, {
        headSha,
        repoBranch: selectedRepo?.branch ?? null,
        wip: state.wip,
        wipVisible,
        wipLabel: t.ui.wipRowMessage
      }),
    [state.commits, headSha, selectedRepo, state.wip, wipVisible, t]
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
  const widths = {
    refs: state.colWidths.refs ?? BASE_WIDTHS.refs,
    message: state.colWidths.message ?? null,
    author: state.colWidths.author ?? BASE_WIDTHS.author,
    datetime: state.colWidths.datetime ?? BASE_WIDTHS.datetime,
    sha: state.colWidths.sha ?? BASE_WIDTHS.sha,
    changes: state.colWidths.changes ?? BASE_WIDTHS.changes
  }
  const graphWidth = graphWidthOf(scene.laneCount, state.colWidths.graph)
  const treeNodes = useMemo(() => buildFileTree(state.files.files), [state.files.files])
  // WIP commit box: the row counts come from the same grouping the lower list renders, and the
  // box rules fold the host capability, the write gate and the message text into its props.
  const commitGroups = useMemo(() => groupsOf(state.wip?.files ?? []), [state.wip])
  const writeBusy = state.actionBusy || (state.bot !== null && state.loading)
  const commitBox = commitBoxOf({
    stagedCount: commitGroups.staged.length,
    changesCount: commitGroups.changes.length,
    text: commitText,
    busy: writeBusy,
    commitSupported: state.commitSupported,
    generating: commitGenerating
  })
  const err = state.error
  // A WIP file with both sides yields one row per side; the change count stays per file.
  const fileCount = state.selectedSha === 'WIP' && state.wip !== null ? state.wip.files.length : state.files.files.length
  const stats =
    state.files.status === 'ready' && state.files.summary !== null
      ? statLine(locale, fileCount, state.files.summary.add, state.files.summary.mod, state.files.summary.del)
      : null
  /** Expanded refs list: every ref beyond the primary badge with its dot tone. */
  const expandedRefsOf = (row: TableRowVM) =>
    fullRefsOf(row.refs, branchLookup.names).map((full) => ({
      label: full,
      tone: primaryRefOf([full], branchLookup.names)?.tone ?? 'neutral'
    }))
  /** Row-menu id → localized label (the model only carries ids and busy flags). */
  const rowMenuLabels: Record<string, string> = {
    fetch: t.ui.rowMenuFetch,
    pull: t.ui.rowMenuPull,
    createBranch: t.ui.rowMenuCreateBranch,
    switchBranch: t.ui.rowMenuSwitchBranch,
    copyBranch: t.ui.rowMenuCopyBranch,
    copyTag: t.ui.rowMenuCopyTag,
    copySha: t.ui.rowMenuCopySha,
    copyRemote: t.ui.rowMenuCopyRemote,
    copyPath: t.ui.rowMenuCopyPath
  }
  /** The menu's row (null when the row left the window, e.g. after a workspace switch). */
  const menuRow = rowMenu === null ? null : (rowsBySha.get(rowMenu.sha) ?? null)
  /** Expanded ref the open menu was requested from (null for a row-body or badge right-click). */
  const menuTargetRef = rowMenu?.targetRef ?? null
  /** Panel facts shared by the row-menu model, the switch target lookup and its select handler. */
  const rowMenuContext = {
    rootRepo: state.repoKey === '',
    hasRemote: state.remoteUrl !== null,
    hasWorkspacePath: state.workspacePath !== null,
    busy: state.actionBusy || state.loading,
    writeSupported: state.writeSupported,
    fetchRepositorySupported: state.fetchRepositorySupported,
    localBranches: branchLookup.names,
    targetRef: menuTargetRef,
    fromBadge: rowMenu?.fromBadge === true,
    currentBranch: selectedRepo?.branch ?? null
  }
  /** Local branch the open menu may switch to (null when the menu targets none). */
  const menuSwitchTarget = menuRow === null ? null : switchTargetOf(menuRow, rowMenuContext)
  /** Visible groups of the open row menu; empty while no row resolves. */
  const menuGroups: RowMenuItem[][] =
    menuRow === null
      ? []
      : (rowMenuOf(menuRow, rowMenuContext) ?? []).map((group) =>
          group.map((item) => ({
            id: item.id,
            label:
              item.id === 'switchToBranch'
                ? t.ui.rowMenuSwitchTo.replace('{name}', menuSwitchTarget ?? '')
                : (rowMenuLabels[item.id] ?? item.id),
            disabled: item.disabled === true
          }))
        )
  /** Branch-name dialog title: create names the row's short SHA as the start point. */
  const dialogTitle =
    dialog === null
      ? ''
      : dialog.mode === 'create'
        ? t.ui.dialogCreateTitle.replace('{sha}', dialog.sha.slice(0, 7))
        : t.ui.dialogSwitchTitle
  /** The WIP file row the open file menu belongs to (null when the row left the list). The area
   *  identifies the side: one file can carry a staged and a changes row at the same path. */
  const menuFile =
    fileMenu === null
      ? null
      : (state.files.files.find((file) => file.path === fileMenu.path && file.area === fileMenu.area) ?? null)
  /** Localized label of one file-menu id (an untracked row's discard reads as a deletion). */
  function fileMenuLabelOf(id: string, file: FileEntryVM): string {
    if (id === 'openChanges') {
      return t.ui.fileMenuOpenChanges
    }
    if (id === 'stage') {
      return t.ui.fileMenuStage
    }
    if (id === 'unstage') {
      return t.ui.fileMenuUnstage
    }
    if (id === 'discard') {
      return file.area === 'untracked' ? t.ui.fileMenuDelete : t.ui.fileMenuDiscard
    }
    if (id === 'copyPath') {
      return t.ui.fileMenuCopyPath
    }
    return id
  }
  /** Visible groups of the open file menu; empty while no row resolves. */
  const fileMenuGroups: RowMenuItem[][] =
    menuFile === null
      ? []
      : fileMenuOf(menuFile, { stageSupported: state.stageSupported }).map(
          (group) => group.map((item) => ({ id: item.id, label: fileMenuLabelOf(item.id, menuFile) }))
        )

  /**
   * Copy one resolved menu text through the click gesture; the controller shows the one-line
   * result (the guest denies the async clipboard API, D-005).
   */
  function copyRowText(text: string | null): void {
    if (text === null) {
      return
    }
    controller.notifyCopy(copyText({ document, text }))
  }

  /** Row-menu select: write items go through the controller, copy items resolve their text
   *  through the pure lookup and land in the one-line result. */
  function onRowMenuSelect(id: string): void {
    const row = menuRow
    if (row === null) {
      return
    }
    if (id === 'fetch') {
      void controller.fetchRepo()
    } else if (id === 'pull') {
      void controller.pullRepo()
    } else if (id === 'createBranch') {
      setDialog({ mode: 'create', sha: row.sha, error: '' })
    } else if (id === 'switchBranch') {
      setDialog({ mode: 'switch', sha: '', error: '' })
    } else if (id === 'switchToBranch') {
      if (menuSwitchTarget !== null) {
        void beginSwitch(menuSwitchTarget)
      }
    } else {
      copyRowText(
        rowCopyTextOf(id, row, {
          localBranches: branchLookup.names,
          remoteUrl: state.remoteUrl,
          workspacePath: state.workspacePath,
          targetRef: menuTargetRef
        })
      )
    }
  }

  /** Branch-badge switch: read-only clean precheck, then confirm (clean) or warn (dirty/error). */
  async function beginSwitch(name: string): Promise<void> {
    const outcome = await controller.checkBranchSwitch(name)
    if (!outcome.ok) {
      if (outcome.reason !== '') {
        setSwitchWarning({ body: outcome.reason })
      }
      return
    }
    setSwitchConfirm({ name })
  }

  /** Confirmed switch: success closes the dialog (the controller reloads the graph); a host
   *  refusal closes the dialog, clears the duplicate danger notice and shows the warning dialog. */
  async function confirmSwitch(): Promise<void> {
    if (switchConfirm === null) {
      return
    }
    const name = switchConfirm.name
    const outcome = await controller.switchBranchTo(name)
    setSwitchConfirm(null)
    if (!outcome.ok && outcome.error !== '') {
      controller.dismissActionNotice()
      setSwitchWarning({ body: outcome.error })
    }
  }

  /** Name-dialog submit: a failure keeps the dialog open with the host reason on its error line. */
  async function submitDialog(name: string): Promise<void> {
    if (dialog === null) {
      return
    }
    const pending = dialog
    setDialog({ ...pending, error: '' })
    const outcome =
      pending.mode === 'create'
        ? await controller.createBranchAt(name, pending.sha)
        : await controller.switchBranchTo(name)
    if (outcome.ok) {
      setDialog(null)
      return
    }
    if (outcome.error !== '') {
      setDialog((current) => (current === null ? null : { ...current, error: outcome.error }))
    }
  }

  /** File-menu select: opening goes through the row's staged flag, writes through the controller,
   *  discard opens the confirmation, and the copy resolves the repository-relative path. */
  function onFileMenuSelect(id: string): void {
    const file = menuFile
    const sha = state.selectedSha
    if (file === null || sha === null) {
      return
    }
    if (id === 'openChanges') {
      void controller.openFileDiff(sha, file.path, file.staged === true, file.area)
    } else if (id === 'stage') {
      void controller.stagePaths([file.path])
    } else if (id === 'unstage') {
      void controller.unstagePaths([file.path])
    } else if (id === 'discard') {
      setDiscardTarget({ path: file.path, untracked: file.area === 'untracked' })
    } else if (id === 'copyPath') {
      controller.notifyCopy(copyText({ document, text: file.path }))
    }
  }

  /** Discard confirmation: the dialog holds its busy state until the action settles, then closes
   *  (a failure lands in the one-line result notice and the list stays as it was). */
  async function confirmDiscard(): Promise<void> {
    if (discardTarget === null) {
      return
    }
    await controller.discardFile(discardTarget.path)
    setDiscardTarget(null)
  }

  /** Commit submit: success clears the draft and shows the done line; a failure keeps the draft
   *  (the controller's result notice carries the host reason). */
  async function submitCommit(): Promise<void> {
    const outcome = await controller.commitStaged(commitText)
    if (outcome.ok) {
      setCommitText('')
      setCommitStatus({ tone: 'accent', text: t.ui.commitDone })
    } else {
      setCommitStatus(null)
    }
  }

  /** Message generation: success replaces the draft, a failure lands on the status line and keeps
   *  the typed text untouched. */
  async function generateMessageForCommit(): Promise<void> {
    setCommitGenerating(true)
    try {
      const outcome = await controller.generateCommitMessage()
      if (outcome.ok) {
        setCommitText(outcome.message)
        setCommitStatus(null)
      } else if (outcome.error !== '') {
        setCommitStatus({ tone: 'danger', text: `${t.ui.generateFailedPrefix}${outcome.error}` })
      }
    } finally {
      setCommitGenerating(false)
    }
  }
  /** Upper table scroll container (edge-triggered block loads and the anchor-row measurements). */
  const upperBodyRef = useRef<HTMLDivElement | null>(null)
  /** Main column: the splitter previews its drag by writing --lower-share on this element. */
  const mainRef = useRef<HTMLElement | null>(null)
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

  const revealedMainline = useRef<PanelState['mainlineReveal']>(null)
  useLayoutEffect(() => {
    const request = state.mainlineReveal
    const el = upperBodyRef.current
    if (!el || state.loading || !request || request === revealedMainline.current || request.sha !== state.selectedSha) return
    const row = el.querySelector<HTMLElement>(`[data-row-sha="${CSS.escape(request.sha)}"]`)
    if (!row) return
    revealedMainline.current = request
    anchorRef.current = null
    const bounds = row.getBoundingClientRect()
    el.scrollTop += bounds.top - el.getBoundingClientRect().top - (el.clientHeight - bounds.height) / 2
  }, [state.mainlineReveal, state.selectedSha, state.loading, state.upperCollapsed])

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

  // Worktrees are independent of their repositories and reuse repository search and virtualization.
  const options = useMemo(() => state.bot?.targets.map(tree => ({
    value: tree.workspaceId,
    label: [tree.repoName, tree.displayName, tree.branch, tree.isMainWorktree ? t.ui.mainTarget : ''].filter(Boolean).join(' · ')
  })), [state.bot, t.ui.mainTarget])
  return (
    <div className="panel">
      {options && (
        <div className="toolbar bot-target">
          <SearchSelect
            icon={GitBranch}
            ariaLabel={t.ui.targetLabel}
            value={state.workspaceId}
            valueLabel={options.find(option => option.value === state.workspaceId)?.label ?? t.ui.chooseTarget}
            disabled={state.loading || options.length === 0}
            labels={{ placeholder: t.ui.optionSearchPlaceholder, noMatch: t.ui.optionNoMatch }}
            loadPage={async ({ query, offset, limit, selected }) => {
              const matches = filterOptions(options, query)
              const start = selected ? Math.max(0, matches.findIndex(item => item.value === selected)) : offset
              return { items: matches.slice(start, start + limit), offset: start, total: matches.length, revision: query }
            }}
            onChange={id => void controller.selectTarget(id)}
          />
        </div>
      )}
      <RepoBar
        key={state.workspaceId}
        locale={locale}
        loadRepoPage={controller.loadRepoPage}
        loadBranchPage={controller.loadBranchPage}
        repos={state.repos}
        repoKey={state.repoKey}
        branches={state.branchList}
        hasHead={headSha !== null}
        branchFilter={state.branchFilter}
        loading={state.loading}
        busyReason={state.actionBusy ? state.actionNotice?.text ?? t.ui.loading : null}
        search={state.search}
        labels={{
          repoSelect: t.ui.repoSelectLabel,
          branchSelect: t.ui.branchSelectLabel,
          branchCurrent: t.ui.branchCurrent,
          optionSearchPlaceholder: t.ui.optionSearchPlaceholder,
          optionNoMatch: t.ui.optionNoMatch,
          refresh: t.ui.refreshLabel,
          searchLabel: t.ui.searchLabel,
          searchPlaceholder: t.ui.searchPlaceholder,
          fetchButton: t.ui.fetchButton,
          fetchRepositoryUnsupported: t.ui.fetchRepositoryUnsupported,
          loading: t.ui.loading,
          noReposTitle: t.ui.noReposTitle,
          writeUnsupported: t.ui.writeUnsupported
        }}
        repoLabelOf={(repo) => repoOptionLabel(locale, repo.name, repo.relPath)}
        onRepoChange={(repo) => void controller.switchRepo(repo.key, repo)}
        onBranchChange={(branch) => void controller.switchBranch(branch)}
        onRefresh={() => void controller.loadAll()}
        fetchEnabled={state.writeSupported}
        fetchRepositorySupported={state.fetchRepositorySupported}
        onFetch={() => void controller.fetchRepo()}
        onSearchChange={(value) => controller.searchInput(value)}
      />
      {columnsMenu !== null ? (
        <ColumnsMenu
          x={columnsMenu.x}
          y={columnsMenu.y}
          visibleColumns={state.visibleColumns}
          labels={{ title: t.ui.columnsMenuTitle, ...t.columns, changes: t.ui.showChangesColumn }}
          onToggle={(col) => {
            setColumnsMenu(null)
            void controller.toggleColumn(col)
          }}
          onClose={() => setColumnsMenu(null)}
        />
      ) : null}
      {rowMenu !== null && menuGroups.length > 0 ? (
        <RowContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          groups={menuGroups}
          ariaLabel={t.ui.rowMenuLabel}
          onSelect={onRowMenuSelect}
          onClose={() => setRowMenu(null)}
        />
      ) : null}
      {fileMenu !== null && menuFile !== null && fileMenuGroups.length > 0 ? (
        <RowContextMenu
          x={fileMenu.x}
          y={fileMenu.y}
          groups={fileMenuGroups}
          ariaLabel={t.ui.fileMenuLabel}
          onSelect={onFileMenuSelect}
          onClose={() => setFileMenu(null)}
        />
      ) : null}
      {dialog !== null ? (
        <NameDialog
          mode={dialog.mode}
          title={dialogTitle}
          // The reload a successful action starts is part of its busy window: the dialog must not
          // accept a second submit before it closes itself.
          busy={state.actionBusy || state.loading}
          error={dialog.error}
          labels={{
            placeholder: t.ui.dialogBranchPlaceholder,
            confirm: t.ui.dialogConfirm,
            cancel: t.ui.dialogCancel,
            nameRequired: t.ui.dialogNameRequired,
            nameLeadingDash: t.ui.dialogNameLeadingDash
          }}
          onSubmit={(name) => void submitDialog(name)}
          onCancel={() => setDialog(null)}
        />
      ) : null}
      {state.preview && (
        <ConfirmDialog
          title={state.preview.path}
          body={state.preview.kind === 'binary' ? <span className="bot-preview">{t.ui.fileBinary}</span> : (
            <span className="bot-preview">
              {state.preview.truncated && <strong>{t.ui.previewTruncated}</strong>}
              <code>{state.preview.patch ? state.preview.patch.split('\n').map((line, index) => (
                <span key={index} className={line.startsWith('+') ? 'tone-success' : line.startsWith('-') ? 'tone-danger' : 'tone-accent'}>
                  {line}{'\n'}
                </span>
              )) : t.ui.previewEmpty}</code>
            </span>
          )}
          confirmLabel={t.ui.previewClose}
          busy={false}
          onConfirm={controller.closePreview}
          onCancel={controller.closePreview}
        />
      )}
      {discardTarget !== null ? (
        <ConfirmDialog
          title={t.ui.discardTitle}
          // The copy states the effect: a tracked file is restored, an untracked file is deleted.
          body={discardTarget.untracked ? t.ui.discardBodyUntracked : t.ui.discardBodyTracked}
          confirmLabel={t.ui.dialogConfirm}
          cancelLabel={t.ui.dialogCancel}
          busy={writeBusy}
          onConfirm={() => void confirmDiscard()}
          onCancel={() => setDiscardTarget(null)}
        />
      ) : null}
      {switchConfirm !== null ? (
        <ConfirmDialog
          title={t.ui.dialogSwitchTitle}
          body={t.ui.switchConfirmBody.replace('{name}', switchConfirm.name)}
          confirmLabel={t.ui.dialogConfirm}
          cancelLabel={t.ui.dialogCancel}
          busy={state.actionBusy || state.loading}
          onConfirm={() => void confirmSwitch()}
          onCancel={() => setSwitchConfirm(null)}
        />
      ) : null}
      {switchWarning !== null ? (
        <ConfirmDialog
          title={t.ui.switchWarningTitle}
          body={switchWarning.body}
          confirmLabel={t.ui.dialogConfirm}
          cancelLabel={null}
          busy={false}
          onConfirm={() => setSwitchWarning(null)}
          onCancel={() => setSwitchWarning(null)}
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
      {state.prefWarning !== null ? (
        <div className="notice warning">
          <strong>{t.ui.prefSaveWarningTitle}</strong>
          <span>{state.prefWarning}</span>
        </div>
      ) : null}
      {state.actionNotice !== null ? (
        <div className={`notice ${state.actionNotice.tone}`}>
          <span>{state.actionNotice.text}</span>
          <button type="button" className="notice-dismiss" onClick={() => controller.dismissActionNotice()}>
            {t.ui.dismiss}
          </button>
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
      <main
        ref={mainRef}
        className={state.upperCollapsed ? 'main upper-collapsed' : 'main'}
        // The splitter preview and every commit land on this one custom property; the region CSS
        // reads it for both flex factors (DP-20261209-02).
        style={{ '--lower-share': state.regionShare } as CSSProperties}
      >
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
              {state.upperCollapsed ? <ChevronRight /> : <ChevronDown />}
            </button>
            <strong>{t.ui.upperRegionTitle.replace('{repo}', selectedRepo?.name ?? '–')}</strong>
            {regionHeadMeta.shaText !== null ? (
              <span className="region-sha" title={regionHeadMeta.shaTitle ?? undefined}>
                {' · '}
                {regionHeadMeta.shaText}
              </span>
            ) : null}
            {state.loadingKind === 'newer' ? <span className="muted">{t.ui.loading}</span> : null}
            {selectedRepo !== null ? (
              <span className="region-branch">
                <GitBranch aria-hidden="true" />
                <span className="region-branch-name" title={regionHeadMeta.branchText}>
                  {regionHeadMeta.branchText}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  title={t.ui.rowMenuCopyBranch}
                  aria-label={t.ui.rowMenuCopyBranch}
                  disabled={!regionHeadMeta.branchCopyable}
                  onClick={() => {
                    if (regionHeadMeta.branchValue !== null) {
                      controller.notifyCopy(copyText({ document, text: regionHeadMeta.branchValue }))
                    }
                  }}
                >
                  <Copy />
                </button>
              </span>
            ) : null}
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
                  selectedSha={state.selectedSha}
                  expandedRefsSha={state.expandedRefsSha}
                  loading={state.loading}
                  loadingKind={state.loadingKind}
                  hasMoreOlder={state.hasMoreOlder}
                  empty={state.repos.length > 0 && displayRows.size === 0}
                  emptyTitle={compiled.text !== '' ? t.ui.noSearchResultTitle : t.ui.emptyCommitsTitle}
                  emptyDesc={compiled.text !== '' ? t.ui.noSearchResultDesc : t.ui.emptyCommitsDesc}
                  visibleColumns={state.visibleColumns}
                  changesTitleWords={{ unit: t.ui.filesChangedUnit, gap: t.ui.changesTitleGap }}
                  labels={{
                    columns: t.columns,
                    colFit: t.ui.colFitLabel,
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
                  refsLinkStyleOf={refsLinkStyleOf}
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
                  columnOrder={state.columnOrder}
                  onMoveColumn={(from, to) => void controller.moveColumn(from, to)}
                  onOpenColumnsMenu={(x, y) => setColumnsMenu({ x, y })}
                  onRowContextMenu={(sha, x, y) => setRowMenu({ sha, targetRef: null, fromBadge: false, x, y })}
                  onBadgeContextMenu={(sha, x, y) => setRowMenu({ sha, targetRef: null, fromBadge: true, x, y })}
                  onRefContextMenu={(sha, ref, x, y) => setRowMenu({ sha, targetRef: ref, fromBadge: false, x, y })}
                  onColResize={(colId, width) => void controller.setColWidth(colId, width)}
                />
              )}
            </div>
          )}
        </section>
        {/* Both regions expanded: the splitter sits between them; a collapsed region or an empty
            repository hides it entirely (DP-20261209-02 §3.4). */}
        {!state.upperCollapsed && !state.lowerCollapsed && state.repoKey !== null ? (
          <RegionSplit
            share={state.regionShare}
            mainRef={mainRef}
            onCommit={(share) => void controller.setRegionSplit(share)}
            label={t.ui.resizeRegions}
          />
        ) : null}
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
            stageSupported={state.stageSupported}
            commitBox={{
              text: commitText,
              generating: commitGenerating,
              busy: writeBusy,
              // commitBoxOf's visible folds the host capability (the WIP selection is this branch's).
              commitSupported: commitBox.visible,
              canCommit: commitBox.canCommit,
              needsStageFirst: commitBox.needsStageFirst,
              // The line describes this WIP session's last commit/generation; another selection
              // never shows it, so a later return to the WIP row starts clean.
              statusLine: state.selectedSha === 'WIP' ? commitStatus : null,
              labels: {
                label: t.ui.commitBoxLabel,
                placeholder: t.ui.commitBoxPlaceholder,
                commit: t.ui.commitButton,
                generate: t.ui.generateMessage,
                generating: t.ui.generatingMessage,
                stageAll: t.ui.stageAll
              },
              onTextChange: (text) => setCommitText(text),
              onGenerate: () => void generateMessageForCommit(),
              onCommit: () => void submitCommit()
            }}
            actionBusy={writeBusy}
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
              openDiffFailed: t.ui.openDiffFailed,
              groupStaged: t.ui.changesStagedTitle,
              groupChanges: t.ui.changesUnstagedTitle,
              stageFile: t.ui.stageFile,
              unstageFile: t.ui.unstageFile,
              discardFile: t.ui.discardFile,
              stageAll: t.ui.stageAll,
              unstageAll: t.ui.unstageAll
            }}
            onToggleCollapsed={() => void controller.toggleLowerCollapsed()}
            onViewChange={(view) => void controller.setFileView(view)}
            onToggleDir={(path) => controller.toggleDir(path)}
            onOpenFile={(file) => {
              const sha = state.selectedSha
              if (sha !== null) {
                void controller.openFileDiff(sha, file.path, file.staged === true, file.area)
              }
            }}
            onRetryFiles={() => void controller.retryFiles()}
            onStage={(paths) => void controller.stagePaths(paths)}
            onUnstage={(paths) => void controller.unstagePaths(paths)}
            onDiscard={(file) => setDiscardTarget({ path: file.path, untracked: file.area === 'untracked' })}
            onFileContextMenu={(event, file) =>
              setFileMenu({ path: file.path, area: file.area, x: event.clientX, y: event.clientY })
            }
          />
        ) : null}
      </main>
      <WorkspaceLocation
        locale={locale}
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
