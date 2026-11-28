// CMP-005 FileTree: changed files grouped into a path tree (directory collapse/expand, A/M/D/R/T status letters, file press links the diff).
// Input is normalized file entries (raw name-status values from commit.files / XY-derived from wip.status); the grouping is a directly testable pure function.
import { Box, Button, IconButton, Text } from 'orca'
import type { Tone } from 'orca'
import { rowsShownLine, stringsFor } from '../i18n.mjs'
import type { Strings } from '../i18n.mjs'

/** File entry view model: status is the leading letter of the raw name-status/porcelain value (A/M/D/T/R100/C…); add/del are line stats, null for binaries; noStat marks entries without a line-stat source (wip.status). */
export interface FileEntryVM {
  path: string
  status: string
  add: number | null
  del: number | null
  /** No line-stat source (WIP comes from porcelain status, not binary): the stat column stays empty. */
  noStat?: boolean
}

/** Grouped-tree node (directory or file). */
export interface FileTreeNode {
  name: string
  /** Relative prefix path for directories, full path for files. */
  path: string
  kind: 'dir' | 'file'
  /** Entry data for file nodes. */
  file?: FileEntryVM
  children: FileTreeNode[]
}

/** Status letter → semantic Tone (A added/success, M modified/warning, D deleted/danger, R renamed/accent, others neutral). */
export function statusTone(status: string): Tone {
  const letter = status.slice(0, 1)
  if (letter === 'A') {
    return 'success'
  }
  if (letter === 'M') {
    return 'warning'
  }
  if (letter === 'D') {
    return 'danger'
  }
  if (letter === 'R') {
    return 'accent'
  }
  return 'neutral'
}

/**
 * Path list → grouped tree: builds directories level by level on '/', sorted within (directories first, lexicographic).
 * @param files file entry list
 */
export function buildFileTree(files: FileEntryVM[]): FileTreeNode[] {
  const root: FileTreeNode = { name: '', path: '', kind: 'dir', children: [] }
  const dirOf = (node: FileTreeNode, segment: string): FileTreeNode => {
    const path = node.path === '' ? segment : `${node.path}/${segment}`
    let child = node.children.find((item) => item.kind === 'dir' && item.name === segment)
    if (!child) {
      child = { name: segment, path, kind: 'dir', children: [] }
      node.children.push(child)
    }
    return child
  }
  for (const file of files) {
    const segments = file.path.split('/')
    const name = segments.pop() ?? file.path
    const parent = segments.reduce(dirOf, root)
    parent.children.push({ name, path: file.path, kind: 'file', file, children: [] })
  }
  const sortNodes = (nodes: FileTreeNode[]): FileTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) {
        return a.kind === 'dir' ? -1 : 1
      }
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    })
    for (const node of nodes) {
      sortNodes(node.children)
    }
    return nodes
  }
  return sortNodes(root.children)
}

/**
 * Total tree row count (directories + files).
 * @param nodes root node list
 */
export function countTreeRows(nodes: FileTreeNode[]): number {
  let count = 0
  for (const node of nodes) {
    count += 1
    count += countTreeRows(node.children)
  }
  return count
}

/** Flattened render row. */
export interface VisibleRow {
  node: FileTreeNode
  depth: number
}

/**
 * Flatten into render rows (descendants of collapsed directories are skipped; row order is render order).
 * @param nodes root node list
 * @param collapsed set of collapsed directory paths
 */
export function flattenVisible(nodes: FileTreeNode[], collapsed: Set<string>): VisibleRow[] {
  const rows: VisibleRow[] = []
  const walk = (list: FileTreeNode[], depth: number): void => {
    for (const node of list) {
      rows.push({ node, depth })
      if (node.kind === 'dir' && !collapsed.has(node.path)) {
        walk(node.children, depth + 1)
      }
    }
  }
  walk(nodes, 0)
  return rows
}

/** Single-file stat text: `+3 -1`; binaries show the dictionary value; no-stat sources show empty. */
function fileStatText(file: FileEntryVM, t: Strings): string {
  if (file.noStat === true) {
    return ''
  }
  if (file.add === null || file.del === null) {
    return t.ui.fileBinary
  }
  if (file.add === 0 && file.del === 0) {
    return ''
  }
  return `+${file.add} -${file.del}`
}

/** FileTree props. */
export interface FileTreeProps {
  /** Host UI language (resolved by the panel; components never read env). */
  locale: string
  /** Grouped-tree root list. */
  nodes: FileTreeNode[]
  /** Set of collapsed directory paths. */
  collapsed: Set<string>
  /** Directory collapse/expand. */
  onToggleDir: (path: string) => void
  /** Currently selected file path. */
  selectedFile: string | null
  /** File press (triggers the linked diff load). */
  onSelectFile: (path: string) => void
  /** Row window cap (host component-tree node budget, E-06). */
  rowCap: number
  /** Raise the row window cap. */
  onRaiseCap: () => void
}

/**
 * Changed-file tree: directory rows (IconButton collapse/expand) + file rows (status letter + file name + line stats).
 */
export function FileTree(props: FileTreeProps) {
  const t = stringsFor(props.locale)
  const allRows = flattenVisible(props.nodes, props.collapsed)
  const capped = allRows.length > props.rowCap
  const rows = capped ? allRows.slice(0, props.rowCap) : allRows
  return (
    <Box direction="column" gap="none">
      {rows.map((row) => {
        const node = row.node
        if (node.kind === 'dir') {
          const isCollapsed = props.collapsed.has(node.path)
          return (
            <Box key={`dir-${node.path}`} direction="row" align="center" gap="xs" height={22} shrink={false}>
              <Box width={row.depth * 14} shrink={false} />
              <IconButton
                icon={isCollapsed ? 'expand' : 'collapse'}
                label={isCollapsed ? t.ui.dirExpandLabel : t.ui.dirCollapseLabel}
                tooltip={isCollapsed ? t.ui.dirExpandLabel : t.ui.dirCollapseLabel}
                variant="ghost"
                size="xs"
                disabled={false}
                onPress={() => props.onToggleDir(node.path)}
              />
              <Text size="xs" weight="medium">{`${node.name}/`}</Text>
              <Text size="xs" muted>{`${node.children.length}`}</Text>
            </Box>
          )
        }
        const file = node.file as FileEntryVM
        const selected = props.selectedFile === node.path
        return (
          <Box
            key={`file-${node.path}`}
            direction="row"
            align="center"
            gap="xs"
            height={22}
            background={selected ? 'accent' : 'none'}
            shrink={false}
          >
            <Box width={row.depth * 14 + 26} shrink={false} />
            <Box width={12} shrink={false}>
              <Text size="xs" tone={statusTone(file.status)}>{file.status.slice(0, 1)}</Text>
            </Box>
            <Button
              variant="ghost"
              size="xs"
              disabled={false}
              onPress={() => props.onSelectFile(node.path)}
            >
              {node.name}
            </Button>
            <Text size="xs" muted truncate>{fileStatText(file, t)}</Text>
          </Box>
        )
      })}
      {capped ? (
        <Box direction="row" align="center" gap="xs" shrink={false}>
          <Text size="xs" muted>{rowsShownLine(props.locale, props.rowCap, allRows.length)}</Text>
          <Button variant="outline" size="xs" disabled={false} onPress={props.onRaiseCap}>
            {t.ui.showMoreFiles}
          </Button>
        </Box>
      ) : null}
    </Box>
  )
}
