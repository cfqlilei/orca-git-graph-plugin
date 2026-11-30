// CMP-006 LowerRegion (html carrier): collapse header + stat line + file view switch + file tree +
// diff viewer. The components panel split the height with a draggable splitter it could not have;
// here both regions are plain flexible panes with the remembered collapse flags deciding the split.
import type { FileTreeNode } from '../logic/file-tree.mjs'
import type { DiffMode, DiffViewState } from './DiffViewer'
import { DiffViewer } from './DiffViewer'
import { FileTree } from './FileTree'
import type { FilesState } from '../state/store.mjs'
import { diffHintVisibleOf } from '../state/select.mjs'

/** LowerRegion props. */
export interface LowerRegionProps {
  collapsed: boolean
  selectedSha: string | null
  files: FilesState
  treeNodes: FileTreeNode[]
  collapsedDirs: Set<string>
  selectedFile: string | null
  fileView: 'tree' | 'list'
  diff: DiffViewState
  diffMode: DiffMode
  /** Stat line of the selected commit ('' while not ready). */
  statLine: string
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
    selectFileHint: string
    diffLoadFailed: string
    sideBySide: string
    inline: string
    noDiffTitle: string
    noDiffDesc: string
    truncatedTitle: string
    truncatedDesc: string
    loadMoreHunks: string
  }
  onToggleCollapsed: () => void
  onViewChange: (view: 'tree' | 'list') => void
  onToggleDir: (path: string) => void
  onSelectFile: (path: string) => void
  onRetryFiles: () => void
  onModeChange: (mode: DiffMode) => void
  onLoadMoreHunks: () => void
  onRetryDiff: () => void
}

/**
 * Lower change region: header (collapse, title, stat line), selected-commit row, file view tabs,
 * file tree and the diff of the selected file.
 */
export function LowerRegion(props: LowerRegionProps) {
  const selectedCode = props.selectedSha === null ? null : props.selectedSha === 'WIP' ? props.labels.wipRow : props.selectedSha.slice(0, 7)
  return (
    <section className={props.collapsed ? 'lower-region collapsed' : 'lower-region'}>
      <header className="region-head">
        <button type="button" className="icon-button" title={props.collapsed ? props.labels.expand : props.labels.collapse} aria-label={props.collapsed ? props.labels.expand : props.labels.collapse} aria-expanded={!props.collapsed} onClick={props.onToggleCollapsed}>
          {props.collapsed ? '▸' : '▾'}
        </button>
        <strong>{props.labels.title}</strong>
        {props.statLine !== '' ? <span className="muted">{props.statLine}</span> : null}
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
            <div className="file-area">
              <div className="view-tabs" role="tablist" aria-label={props.labels.fileViewLabel}>
                <button
                  type="button"
                  role="tab"
                  className={props.fileView === 'tree' ? 'toggle active' : 'toggle'}
                  aria-selected={props.fileView === 'tree'}
                  onClick={() => props.onViewChange('tree')}
                >
                  {props.labels.fileViewTree}
                </button>
                <button
                  type="button"
                  role="tab"
                  className={props.fileView === 'list' ? 'toggle active' : 'toggle'}
                  aria-selected={props.fileView === 'list'}
                  onClick={() => props.onViewChange('list')}
                >
                  {props.labels.fileViewList}
                </button>
              </div>
              <FileTree
                nodes={props.treeNodes}
                viewMode={props.fileView}
                collapsed={props.collapsedDirs}
                selectedFile={props.selectedFile}
                binaryLabel={props.labels.binary}
                onToggleDir={props.onToggleDir}
                onSelectFile={props.onSelectFile}
              />
            </div>
          )}
          <DiffViewer
            state={props.diff}
            mode={props.diffMode}
            showIdleHint={diffHintVisibleOf(props.files, props.diff.status)}
            labels={{
              selectFileHint: props.labels.selectFileHint,
              loading: props.labels.loading,
              diffLoadFailed: props.labels.diffLoadFailed,
              retry: props.labels.retry,
              sideBySide: props.labels.sideBySide,
              inline: props.labels.inline,
              noDiffTitle: props.labels.noDiffTitle,
              noDiffDesc: props.labels.noDiffDesc,
              truncatedTitle: props.labels.truncatedTitle,
              truncatedDesc: props.labels.truncatedDesc,
              loadMoreHunks: props.labels.loadMoreHunks
            }}
            onModeChange={props.onModeChange}
            onLoadMoreHunks={props.onLoadMoreHunks}
            onRetry={props.onRetryDiff}
          />
        </div>
      )}
    </section>
  )
}
