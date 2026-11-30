// CMP-005 FileTree (html carrier): grouped changed-file tree and the flat list view, with status
// letter, stat text and directory collapse. Clicking a file opens its diff in an editor tab; the
// selected row only marks the last click. Grouping/sorting comes from the pure file-tree module.
import type { FileEntryVM, FileTreeNode } from '../logic/file-tree.mjs'
import { fileStatText, flattenFiles, flattenVisible, statusTone } from '../logic/file-tree.mjs'

/** FileTree props. */
export interface FileTreeProps {
  nodes: FileTreeNode[]
  viewMode: 'tree' | 'list'
  collapsed: Set<string>
  selectedFile: string | null
  /** Localized binary label (stat text of a binary entry). */
  binaryLabel: string
  onToggleDir: (path: string) => void
  onOpenFile: (file: FileEntryVM) => void
}

/**
 * Changed-file tree / flat list.
 */
export function FileTree(props: FileTreeProps) {
  if (props.viewMode === 'list') {
    return (
      <div className="file-tree">
        {flattenFiles(props.nodes).map((file) => (
          <button
            key={`list-${file.path}`}
            type="button"
            className={props.selectedFile === file.path ? 'file-row selected' : 'file-row'}
            onClick={() => props.onOpenFile(file)}
          >
            <span className={`status tone-${statusTone(file.status)}`}>{file.status.slice(0, 1)}</span>
            <span className="file-path">{file.path}</span>
            <span className="file-stat">{fileStatText(file, props.binaryLabel)}</span>
          </button>
        ))}
      </div>
    )
  }
  return (
    <div className="file-tree">
      {flattenVisible(props.nodes, props.collapsed).map((row) => {
        const node = row.node
        if (node.kind === 'dir') {
          const isCollapsed = props.collapsed.has(node.path)
          return (
            <button
              key={`dir-${node.path}`}
              type="button"
              className="dir-row"
              style={{ paddingLeft: row.depth * 14 }}
              aria-expanded={!isCollapsed}
              onClick={() => props.onToggleDir(node.path)}
            >
              <span className="twisty">{isCollapsed ? '▸' : '▾'}</span>
              <span className="dir-name">{`${node.name}/`}</span>
              <span className="muted">{node.children.length}</span>
            </button>
          )
        }
        const file = node.file as FileEntryVM
        return (
          <button
            key={`file-${node.path}`}
            type="button"
            className={props.selectedFile === node.path ? 'file-row selected' : 'file-row'}
            style={{ paddingLeft: row.depth * 14 + 16 }}
            onClick={() => props.onOpenFile(file)}
          >
            <span className={`status tone-${statusTone(file.status)}`}>{file.status.slice(0, 1)}</span>
            <span className="file-path">{node.name}</span>
            <span className="file-stat">{fileStatText(file, props.binaryLabel)}</span>
          </button>
        )
      })}
    </div>
  )
}
