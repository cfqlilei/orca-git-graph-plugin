// CMP-005 FileTree (html carrier): grouped changed-file tree and the flat list view, with status
// letter, stat text and directory collapse. Clicking a file opens its diff in an editor tab; the
// selected row only marks the last click. WIP rows additionally carry the staging action buttons
// of their group (plan DP-20261208-01 §6.2.3): the row container is a div so a button can sit
// beside the open button (the visual smoke counts the .file-row/.dir-row classes, so they stay).
// Grouping/sorting comes from the pure file-tree module, the directory path aggregation from
// logic/change-groups.
import type { MouseEvent, ReactElement } from 'react'
import type { FileEntryVM, FileTreeNode } from '../logic/file-tree.mjs'
import { fileStatText, flattenFiles, flattenVisible, statusTone } from '../logic/file-tree.mjs'
import { pathsUnder } from '../logic/change-groups.mjs'

/** Localized action labels (aria-label and title of the row buttons). */
export interface FileTreeActionLabels {
  stage: string
  unstage: string
  discard: string
}

/** Staging actions one WIP tree wires; null on a commit row's list (no staging there). */
export interface FileTreeActions {
  /** Whether the host offers the staging surface; false renders no action buttons. */
  enabled: boolean
  /** One write action in flight: every action button disabled. */
  busy: boolean
  labels: FileTreeActionLabels
  onStage: (paths: string[]) => void
  onUnstage: (paths: string[]) => void
  onDiscard: (file: FileEntryVM) => void
  onContextMenu: (event: MouseEvent<HTMLElement>, file: FileEntryVM) => void
}

/** Selection key of one file row: WIP rows carry their side, commit rows their path alone. */
function rowKeyOf(file: FileEntryVM): string {
  return typeof file.area === 'string' ? `${file.area}:${file.path}` : file.path
}

/** The change group one tree renders ('staged' rows unstage, 'changes' rows stage). */
export type FileTreeGroup = 'staged' | 'changes' | null

/** FileTree props. */
export interface FileTreeProps {
  nodes: FileTreeNode[]
  viewMode: 'tree' | 'list'
  collapsed: Set<string>
  selectedFile: string | null
  /** Localized binary label (stat text of a binary entry). */
  binaryLabel: string
  /** WIP change group of this tree; null for a commit row's file list. */
  group: FileTreeGroup
  /** WIP staging actions; null for a commit row's file list. */
  actions: FileTreeActions | null
  onToggleDir: (path: string) => void
  onOpenFile: (file: FileEntryVM) => void
}

/**
 * Changed-file tree / flat list.
 */
export function FileTree(props: FileTreeProps) {
  /**
   * Action buttons for one path set: the staged group unstages, the changes group stages (a file
   * row discards first, then stages, in the host source-control panel's order). A conflicted file
   * or a host without the staging surface renders none; a directory button acts on every
   * descendant file (an empty directory has none).
   * @param paths repository-relative paths the button sends
   * @param file the row's file (null on a directory row, which has no discard action)
   */
  function buttonsOf(paths: string[], file: FileEntryVM | null): ReactElement[] {
    const actions = props.actions
    if (actions === null || props.group === null || !actions.enabled) {
      return []
    }
    if (file !== null && file.conflicted === true) {
      return []
    }
    if (paths.length === 0) {
      return []
    }
    if (props.group === 'staged') {
      return [
        <button
          key="unstage"
          type="button"
          className="row-action"
          aria-label={actions.labels.unstage}
          title={actions.labels.unstage}
          disabled={actions.busy}
          onClick={() => actions.onUnstage(paths)}
        >
          −
        </button>
      ]
    }
    const buttons =
      file === null
        ? []
        : [
            <button
              key="discard"
              type="button"
              className="row-action"
              aria-label={actions.labels.discard}
              title={actions.labels.discard}
              disabled={actions.busy}
              onClick={() => actions.onDiscard(file)}
            >
              ↩
            </button>
          ]
    buttons.push(
      <button
        key="stage"
        type="button"
        className="row-action"
        aria-label={actions.labels.stage}
        title={actions.labels.stage}
        disabled={actions.busy}
        onClick={() => actions.onStage(paths)}
      >
        +
      </button>
    )
    return buttons
  }

  /**
   * Right-click of one file row: WIP trees open the file menu, commit lists keep the browser
   * default (they carry no actions).
   */
  function onFileContextMenu(event: MouseEvent<HTMLElement>, file: FileEntryVM): void {
    const actions = props.actions
    if (actions === null || props.group === null) {
      return
    }
    event.preventDefault()
    actions.onContextMenu(event, file)
  }

  if (props.viewMode === 'list') {
    return (
      <div className="file-tree">
        {flattenFiles(props.nodes).map((file) => {
          const buttons = buttonsOf([file.path], file)
          return (
            <div
              key={`list-${file.path}`}
              className={props.selectedFile === rowKeyOf(file) ? 'file-row selected' : 'file-row'}
              onContextMenu={(event) => onFileContextMenu(event, file)}
            >
              <button type="button" className="file-open" onClick={() => props.onOpenFile(file)}>
                <span className={`status tone-${statusTone(file.status)}`}>{file.status.slice(0, 1)}</span>
                <span className="file-path">{file.path}</span>
                <span className="file-stat">{fileStatText(file, props.binaryLabel)}</span>
              </button>
              {buttons.length === 0 ? null : <span className="row-actions">{buttons}</span>}
            </div>
          )
        })}
      </div>
    )
  }
  return (
    <div className="file-tree">
      {flattenVisible(props.nodes, props.collapsed).map((row) => {
        const node = row.node
        if (node.kind === 'dir') {
          const isCollapsed = props.collapsed.has(node.path)
          const buttons = buttonsOf(pathsUnder(node), null)
          return (
            <div key={`dir-${node.path}`} className="dir-row" style={{ paddingLeft: row.depth * 14 }}>
              <button type="button" className="dir-toggle" aria-expanded={!isCollapsed} onClick={() => props.onToggleDir(node.path)}>
                <span className="twisty">{isCollapsed ? '▸' : '▾'}</span>
                <span className="dir-name">{`${node.name}/`}</span>
                <span className="muted">{node.children.length}</span>
              </button>
              {buttons.length === 0 ? null : <span className="row-actions">{buttons}</span>}
            </div>
          )
        }
        const file = node.file as FileEntryVM
        const buttons = buttonsOf([file.path], file)
        return (
          <div
            key={`file-${node.path}`}
            className={props.selectedFile === rowKeyOf(file) ? 'file-row selected' : 'file-row'}
            style={{ paddingLeft: row.depth * 14 + 16 }}
            onContextMenu={(event) => onFileContextMenu(event, file)}
          >
            <button type="button" className="file-open" onClick={() => props.onOpenFile(file)}>
              <span className={`status tone-${statusTone(file.status)}`}>{file.status.slice(0, 1)}</span>
              <span className="file-path">{node.name}</span>
              <span className="file-stat">{fileStatText(file, props.binaryLabel)}</span>
            </button>
            {buttons.length === 0 ? null : <span className="row-actions">{buttons}</span>}
          </div>
        )
      })}
    </div>
  )
}
