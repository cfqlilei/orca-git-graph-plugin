// CMP-005 FileTree：变更文件按路径分组树（目录折叠/展开、A/M/D/R/T 状态图标、文件点选联动 diff）。
// 输入为归一后的文件条目（commit.files 的 name-status 原值 / wip.status 的 XY 派生），分组树纯函数可直测。
import { Box, Button, IconButton, Text } from 'orca'
import type { Tone } from 'orca'
import { rowsShownLine, stringsFor } from '../i18n.mjs'
import type { Strings } from '../i18n.mjs'

/** 文件条目视图模型：status 为 name-status/porcelain 原值首字母（A/M/D/T/R100/C…）；add/del 为行统计，二进制为 null；noStat 为无行统计来源（wip.status）。 */
export interface FileEntryVM {
  path: string
  status: string
  add: number | null
  del: number | null
  /** 无行统计来源（WIP 来自 porcelain 状态，非二进制）：统计列显示空。 */
  noStat?: boolean
}

/** 分组树节点（目录或文件）。 */
export interface FileTreeNode {
  name: string
  /** 目录为相对前缀路径，文件为完整路径。 */
  path: string
  kind: 'dir' | 'file'
  /** 文件节点的条目数据。 */
  file?: FileEntryVM
  children: FileTreeNode[]
}

/** 状态字母 → 语义 Tone（A 增/success，M 改/warning，D 删/danger，R 重命名/accent，其余 neutral）。 */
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
 * 路径列表 → 分组树：按 '/' 逐级建目录，目录内排序（目录优先、字典序）。
 * @param files 文件条目列表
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
 * 树总行数（目录 + 文件）。
 * @param nodes 树根列表
 */
export function countTreeRows(nodes: FileTreeNode[]): number {
  let count = 0
  for (const node of nodes) {
    count += 1
    count += countTreeRows(node.children)
  }
  return count
}

/** 展平后的渲染行。 */
export interface VisibleRow {
  node: FileTreeNode
  depth: number
}

/**
 * 展平为渲染行（跳过折叠目录的后代；行序即渲染序）。
 * @param nodes 树根列表
 * @param collapsed 折叠目录路径集合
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

/** 单文件行统计文案：`+3 -1`；二进制显示字典值；无统计来源显示空。 */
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

/** FileTree 入参。 */
export interface FileTreeProps {
  /** 宿主 UI 语言（面板解析后下发，组件不读 env）。 */
  locale: string
  /** 分组树根列表。 */
  nodes: FileTreeNode[]
  /** 折叠目录路径集合。 */
  collapsed: Set<string>
  /** 目录折叠/展开。 */
  onToggleDir: (path: string) => void
  /** 当前选中文件路径。 */
  selectedFile: string | null
  /** 文件点选（联动 diff 加载）。 */
  onSelectFile: (path: string) => void
  /** 行窗口上限（宿主组件树节点预算，E-06）。 */
  rowCap: number
  /** 提升行窗口上限。 */
  onRaiseCap: () => void
}

/**
 * 变更文件树：目录行（IconButton 折叠/展开）+ 文件行（状态字母 + 文件名 + 行统计）。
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
