// CMP-006 LowerRegion (html carrier): collapse header + stat line + file view switch + file tree.
// The components panel split the height with a draggable splitter it could not have; here both
// regions are plain flexible panes with the remembered collapse flags deciding the split. Clicking
// a file opens its diff in an editor tab; a failed click shows one error line. While the WIP row is
// selected the list renders the commit box above two change groups (staged / changes) with group-head
// bulk buttons (plans DP-20261208-01 §6.2.2, DP-20261208-02 §6.2.2); a commit row keeps the single list.
import { ChevronDown, ChevronRight, List, ListTree, Minus, Plus } from 'lucide-react'
import { LineStats } from './LineStats'
import { useMemo } from 'react'
import type { CSSProperties, MouseEvent, ReactElement } from 'react'
import type { FileEntryVM, FileTreeNode } from '../logic/file-tree.mjs'
import type { statLine } from '../i18n.mjs'
import { buildFileTree, lineTotals, statusTone } from '../logic/file-tree.mjs'
import { groupPaths } from '../logic/change-groups.mjs'
import { FileTree } from './FileTree'
import type { FileTreeActions } from './FileTree'
import { CommitBox } from './CommitBox'
import type { CommitBoxProps } from './CommitBox'
import type { FilesState } from '../state/store.mjs'

/** LowerRegion props. */
export interface LowerRegionProps {
  collapsed: boolean
  selectedSha: string | null
  files: FilesState
  treeNodes: FileTreeNode[]
  collapsedDirs: Set<string>
  selectedFile: string | null
  fileView: 'tree' | 'list'
  /** Last failed "open diff" reason (one line, replaced by the next click). */
  openError: string | null
  statLine: ReturnType<typeof statLine> | null
  /** Whether the host offers the staging surface (WIP rows only). */
  stageSupported: boolean
  /** WIP commit box props; the box itself follows the host capacity (WIP selection is guaranteed here). */
  commitBox: CommitBoxProps
  /** One write action in flight (the action buttons disable). */
  actionBusy: boolean
  labels: {
    title: string
    collapse: string
    expand: string
    selectedCommit: string
    wipRow: string
    loading: string
    filesLoadFailed: string
    retry: string
    noFiles: string
    fileViewLabel: string
    fileViewTree: string
    fileViewList: string
    binary: string
    openDiffFailed: string
    groupStaged: string
    groupChanges: string
    stageFile: string
    unstageFile: string
    discardFile: string
    stageAll: string
    unstageAll: string
  }
  onToggleCollapsed: () => void
  onViewChange: (view: 'tree' | 'list') => void
  onToggleDir: (path: string) => void
  onOpenFile: (file: FileEntryVM) => void
  onRetryFiles: () => void
  onStage: (paths: string[]) => void
  onUnstage: (paths: string[]) => void
  onDiscard: (file: FileEntryVM) => void
  onFileContextMenu: (event: MouseEvent<HTMLElement>, file: FileEntryVM) => void
}

/**
 * Lower change region: header (collapse, title, stat line), selected-commit row, file view tabs
 * and the changed-file tree (two change groups while the WIP row is selected).
 */
export function LowerRegion(props: LowerRegionProps) {
  const selectedCode = props.selectedSha === null ? null : props.selectedSha === 'WIP' ? props.labels.wipRow : props.selectedSha.slice(0, 7)
  const totals = useMemo(() => lineTotals(props.files.files), [props.files.files])
  const wipMode = props.selectedSha === 'WIP'
  // The WIP list splits on the row area: the staged side first, every other side under changes.
  const stagedFiles = useMemo(() => props.files.files.filter((file) => file.area === 'staged'), [props.files.files])
  const changeFiles = useMemo(() => props.files.files.filter((file) => file.area !== 'staged'), [props.files.files])
  const stagedNodes = useMemo(() => buildFileTree(stagedFiles), [stagedFiles])
  const changeNodes = useMemo(() => buildFileTree(changeFiles), [changeFiles])
  // One action bundle feeds both WIP trees; a commit row's list has no staging actions.
  const actions: FileTreeActions | null = wipMode
    ? {
        enabled: props.stageSupported,
        busy: props.actionBusy,
        labels: { stage: props.labels.stageFile, unstage: props.labels.unstageFile, discard: props.labels.discardFile },
        onStage: props.onStage,
        onUnstage: props.onUnstage,
        onDiscard: props.onDiscard,
        onContextMenu: props.onFileContextMenu
      }
    : null
  /** Group head: title, row count and the bulk action of that group (hidden while empty). */
  const groupHead = (title: string, count: number, bulk: { label: string; symbol: ReactElement; run: () => void } | null) => (
    <header className="group-head">
      <strong>{title}</strong>
      <span className="group-count">{count}</span>
      {bulk === null ? null : (
        <span className="group-actions">
          <button
            type="button"
            className="group-action"
            aria-label={bulk.label}
            title={bulk.label}
            disabled={props.actionBusy}
            onClick={bulk.run}
          >
            {bulk.symbol}
          </button>
        </span>
      )}
    </header>
  )
  /** Whether a group renders its bulk button: staging enabled and the group non-empty. */
  const bulkOf = (files: FileEntryVM[], label: string, symbol: ReactElement, run: (paths: string[]) => void) =>
    props.stageSupported && files.length > 0 ? { label, symbol, run: () => run(groupPaths(files)) } : null
  return (
    <section className={props.collapsed ? 'lower-region collapsed' : 'lower-region'}>
      <header className="region-head">
        <button type="button" className="icon-button" title={props.collapsed ? props.labels.expand : props.labels.collapse} aria-label={props.collapsed ? props.labels.expand : props.labels.collapse} aria-expanded={!props.collapsed} onClick={props.onToggleCollapsed}>
          {props.collapsed ? <ChevronRight /> : <ChevronDown />}
        </button>
        <strong>{props.labels.title}</strong>
        {props.statLine && (
          <span className="file-counts muted" title={props.statLine.title}>
            {props.statLine.prefix}
            {props.statLine.items.map(({ status, count }, index) => (
              <span key={status} className={`tone-${count === 0 ? 'neutral' : statusTone(status)}`}>
                {index > 0 ? ' ' : ''}{status} {count}
              </span>
            ))}
          </span>
        )}
        {props.files.status === 'ready' && totals && <LineStats {...totals} />}
      </header>
      {props.collapsed ? null : (
        <div className="lower-body">
          {selectedCode !== null ? (
            <div className="selected-commit">
              <span className="muted">{props.labels.selectedCommit}</span>
              <code>{selectedCode}</code>
            </div>
          ) : null}
          {props.files.status === 'loading' ? (
            <div className="diff-state muted">{props.labels.loading}</div>
          ) : props.files.status === 'error' ? (
            <div className="diff-state error">
              <strong>{props.labels.filesLoadFailed}</strong>
              <span>{props.files.error}</span>
              <button type="button" onClick={props.onRetryFiles}>
                {props.labels.retry}
              </button>
            </div>
          ) : props.files.status === 'ready' && props.files.files.length === 0 ? (
            <div className="diff-state muted">{props.labels.noFiles}</div>
          ) : (
            <div
              className="file-area"
              style={{ '--file-del-width': `${String(totals?.del ?? 0).length + 1}ch` } as CSSProperties}
            >
              <div className="view-tabs" role="tablist" aria-label={props.labels.fileViewLabel}>
                <button
                  type="button"
                  role="tab"
                  className={props.fileView === 'tree' ? 'toggle active' : 'toggle'}
                  aria-selected={props.fileView === 'tree'}
                  aria-label={props.labels.fileViewTree}
                  title={props.labels.fileViewTree}
                  onClick={() => props.onViewChange('tree')}
                >
                  <ListTree />
                </button>
                <button
                  type="button"
                  role="tab"
                  className={props.fileView === 'list' ? 'toggle active' : 'toggle'}
                  aria-selected={props.fileView === 'list'}
                  aria-label={props.labels.fileViewList}
                  title={props.labels.fileViewList}
                  onClick={() => props.onViewChange('list')}
                >
                  <List />
                </button>
              </div>
              {wipMode ? (
                <div className="change-groups">
                  <CommitBox {...props.commitBox} />
                  <section className="change-group">
                    {groupHead(props.labels.groupStaged, stagedFiles.length, bulkOf(stagedFiles, props.labels.unstageAll, <Minus />, props.onUnstage))}
                    <FileTree
                      nodes={stagedNodes}
                      viewMode={props.fileView}
                      collapsed={props.collapsedDirs}
                      selectedFile={props.selectedFile}
                      binaryLabel={props.labels.binary}
                      group="staged"
                      actions={actions}
                      onToggleDir={props.onToggleDir}
                      onOpenFile={props.onOpenFile}
                    />
                  </section>
                  <section className="change-group">
                    {groupHead(props.labels.groupChanges, changeFiles.length, bulkOf(changeFiles, props.labels.stageAll, <Plus />, props.onStage))}
                    <FileTree
                      nodes={changeNodes}
                      viewMode={props.fileView}
                      collapsed={props.collapsedDirs}
                      selectedFile={props.selectedFile}
                      binaryLabel={props.labels.binary}
                      group="changes"
                      actions={actions}
                      onToggleDir={props.onToggleDir}
                      onOpenFile={props.onOpenFile}
                    />
                  </section>
                </div>
              ) : (
                <FileTree
                  nodes={props.treeNodes}
                  viewMode={props.fileView}
                  collapsed={props.collapsedDirs}
                  selectedFile={props.selectedFile}
                  binaryLabel={props.labels.binary}
                  group={null}
                  actions={null}
                  onToggleDir={props.onToggleDir}
                  onOpenFile={props.onOpenFile}
                />
              )}
            </div>
          )}
          {props.openError !== null ? (
            <div className="diff-state error">{`${props.labels.openDiffFailed}${props.openError}`}</div>
          ) : null}
        </div>
      )}
    </section>
  )
}
