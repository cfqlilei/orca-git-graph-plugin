// Changed-file tree grouping (REQ-009 / CMP-005): the components FileTree's pure helpers, moved out
// of the JSX module so the html view can reuse them and node --test can cover them.

/**
 * Path list → grouped tree: builds directories level by level on '/', sorted within (directories
 * first, lexicographic).
 * @param {Array<{path: string, status: string, add: number | null, del: number | null, noStat?: boolean}>} files file entry list
 * @returns {Array<object>} root node list
 */
export function buildFileTree(files) {
  const root = { name: '', path: '', kind: 'dir', children: [] }
  /** Directory node of one path segment, created on first use. */
  const dirOf = (node, segment) => {
    const path = node.path === '' ? segment : `${node.path}/${segment}`
    let child = node.children.find((item) => item.kind === 'dir' && item.name === segment)
    if (!child) {
      child = { name: segment, path, kind: 'dir', children: [] }
      node.children.push(child)
    }
    return child
  }
  for (const file of files) {
    // git status collapses an untracked directory to `? sub/`; the empty last segment is not a
    // name, so the row keeps its path and renders as `sub/` (one row: its contents are unknown).
    const collapsed = file.path.endsWith('/')
    const segments = (collapsed ? file.path.slice(0, -1) : file.path).split('/')
    const name = collapsed ? `${segments.pop() ?? file.path}/` : (segments.pop() ?? file.path)
    const parent = segments.reduce(dirOf, root)
    parent.children.push({ name, path: file.path, kind: 'file', file, children: [] })
  }
  /** Sort siblings in place: directories first, then lexicographic; recurse into directories. */
  const sortNodes = (nodes) => {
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
 * @param {Array<object>} nodes root node list
 * @returns {number}
 */
export function countTreeRows(nodes) {
  let count = 0
  for (const node of nodes) {
    count += 1
    count += countTreeRows(node.children)
  }
  return count
}

/**
 * Flatten into render rows (descendants of collapsed directories are skipped; row order is render
 * order).
 * @param {Array<object>} nodes root node list
 * @param {Set<string>} collapsed set of collapsed directory paths
 * @returns {Array<{node: object, depth: number}>}
 */
export function flattenVisible(nodes, collapsed) {
  const rows = []
  /** Depth-first walk, skipping the descendants of collapsed directories. */
  const walk = (list, depth) => {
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

/**
 * Flatten the tree into its file entries (list view source; sorted by full path).
 * @param {Array<object>} nodes root node list
 * @returns {Array<object>} file entries sorted by full path
 */
export function flattenFiles(nodes) {
  const out = []
  /** Depth-first walk collecting file nodes. */
  const walk = (list) => {
    for (const node of list) {
      if (node.kind === 'dir') {
        walk(node.children)
      } else if (node.file) {
        out.push(node.file)
      }
    }
  }
  walk(nodes)
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * Status letter → semantic tone (A added/success, M modified/warning, D deleted/danger, R renamed/
 * accent, others neutral).
 * @param {string} status raw status value
 * @returns {'success' | 'warning' | 'danger' | 'accent' | 'neutral'}
 */
export function statusTone(status) {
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
 * Single-file stat text: `+3 -1`; binaries show the dictionary value; no-stat sources show empty.
 * @param {{add: number | null, del: number | null, noStat?: boolean}} file file entry
 * @param {string} binaryLabel localized binary label
 * @returns {string}
 */
export function fileStatText(file, binaryLabel) {
  if (file.noStat === true) {
    return ''
  }
  if (file.add === null || file.del === null) {
    return binaryLabel
  }
  if (file.add === 0 && file.del === 0) {
    return ''
  }
  return `+${file.add} -${file.del}`
}

export function lineTotals(files) {
  let total = null
  for (const { add, del } of files) {
    if (Number.isFinite(add) && Number.isFinite(del)) {
      total ??= { add: 0, del: 0 }
      total.add += add
      total.del += del
    }
  }
  return total
}
