// UI layout revamp 2 — P2 GraphTable integration suite (TC-002/003/006/011): horizontal-scroll
// removal (shrinkable columns over floors, graph column pinned), the vertical-line fit handle,
// full-column truncation and the count-only changes cell.
// Table redesign (DP-20261129-06): the '│' handle is replaced by the 20px handle-slot grid shared
// by all three row skeletons (header/data/elbow), the double-press fit target moves onto the header
// column-name buttons, and the row separators are gone (ruling 1A).
// `orca plugin test .` mounts the panel in Node with Orca's own runtime and real tree validator.
// This file is transpiled by orca plugin test and excluded from tsc -p . (tsconfig excludes *.test.tsx).
import { assert, mount, mockHost, test } from 'orca/testing'
import * as panel from './panel'
import { cleanup, git, initRepo, tmpRoot } from '../tests/helpers.mjs'
import { createWorkerRouter } from '../tests/panel-support.mjs'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Fixture root (built lazily once; cleaned up in finally). */
let root = ''
let ready = false

/** Idempotent fixture: two commits on main + one long-named feat commit + no-ff merge + a tag. */
async function ensureFixture(): Promise<void> {
  if (ready) {
    return
  }
  root = await tmpRoot()
  await initRepo(root)
  await git(root, 'commit', '--allow-empty', '-m', '主线提交二')
  await git(root, 'checkout', '-b', 'feat')
  await git(root, 'commit', '--allow-empty', '-m', '分支提交')
  await git(root, 'branch', '-m', 'feature/very-long-branch-name')
  await git(root, 'checkout', 'main')
  await git(root, 'merge', '--no-ff', 'feature/very-long-branch-name', '-m', '合并分支')
  await git(root, 'tag', 'v1')
  ready = true
}

/** Mount the panel against the fixture (same routing shape as the panel suite). */
async function mountPanel() {
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-test',
        branch: 'main',
        displayName: 'fixture',
        terminals: []
      }
    }
  })
  // routeRequests lacks a type declaration but exists at runtime (Orca 1.4.281)
  const bridge = host as unknown as {
    routeRequests: (h: (name: string, input: unknown) => Promise<unknown>) => () => void
  }
  const router = createWorkerRouter(root)
  const stop = bridge.routeRequests(async (name, input) => router.handler(name, input))
  const view = await mount(panel, { host })
  return { view, stop }
}

/** Tree node (minimal type face of the drawnTree structure). */
interface TreeNode {
  type?: string
  props?: Record<string, unknown>
  children?: Array<TreeNode | string>
}

/** Concatenate all text inside a subtree. */
function subtreeText(node: TreeNode | null | undefined): string {
  if (!node) {
    return ''
  }
  if (typeof node === 'string') {
    return node
  }
  return (node.children ?? []).map((child) => (typeof child === 'string' ? child : subtreeText(child))).join('')
}

/** All Box nodes in the tree (depth-first). */
function allBoxes(node: TreeNode | null | undefined): TreeNode[] {
  if (!node || typeof node === 'string') {
    return []
  }
  const own = node.type === 'Box' ? [node] : []
  return [...own, ...(node.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : allBoxes(child)))]
}

/** First subtree node matching pred (depth-first). */
function findNode(node: TreeNode | null | undefined, pred: (candidate: TreeNode) => boolean): TreeNode | null {
  if (!node || typeof node === 'string') {
    return null
  }
  if (pred(node)) {
    return node
  }
  for (const child of node.children ?? []) {
    if (typeof child !== 'string') {
      const hit = findNode(child, pred)
      if (hit) {
        return hit
      }
    }
  }
  return null
}

test('TC-002-1 正常：根容器无横向滚动；固定列可收缩（宽度+收缩地板，无 shrink 锁死）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    // No horizontal scroll container anywhere (the old root carried scroll="x")
    assert(
      !allBoxes(view.drawnTree()).some((box) => box.props?.scroll === 'x'),
      '不应存在 scroll="x" 容器'
    )
    // The refs header column: preset width 150 over its shrink floor 48, no shrink lock
    const refsHeader = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.width === 150 && subtreeText(n) === 'Refs'
    )
    assert(refsHeader !== null, 'refs 表头列（宽 150）应存在')
    assert.notEqual(refsHeader?.props?.shrink, false, 'refs 列不应 shrink 锁死')
    assert.equal(refsHeader?.props?.minWidth, 48, 'refs 列应带收缩地板 minWidth 48')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-002-2 边界：autofit 覆盖激活列恢复 shrink 锁死定宽', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Pair two presses on the refs header column-name button → override pinned (DP-06 D-001)
    const refsName = view.findAll({ type: 'Button', text: 'Refs' })[0]
    assert(refsName !== undefined, 'refs 表头列名按钮应存在')
    await view.press(refsName)
    await view.settled()
    await view.press(refsName)
    await view.settled()
    const override = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert(typeof override?.refs === 'number', 'refs 覆盖宽度应写入 storage')
    const pinned = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.width === override?.refs && n.props?.shrink === false && subtreeText(n) === 'Refs'
    )
    assert(pinned !== null, '覆盖激活的 refs 列应 shrink 锁死定宽')
    // Restore (double again) → the pinned box disappears
    await view.press(refsName)
    await view.settled()
    await view.press(refsName)
    await view.settled()
    assert(
      findNode(
        view.drawnTree(),
        (n) => n.type === 'Box' && n.props?.shrink === false && subtreeText(n) === 'Refs'
      ) === null,
      '还原后 refs 列不再锁死'
    )
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-002-3 异常：图形列保持 shrink 锁死（连线不可截断）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Inside the header, the only shrink-locked Box wider than the 2px left bar is the graph column
    const header = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && n.props?.background === 'muted'
    )
    assert(header !== null, '表头行应存在')
    const graphCols = allBoxes(header).filter(
      (box) => box.props?.shrink === false && typeof box.props?.width === 'number' && box.props?.width > 8
    )
    assert(graphCols.length > 0, '图形列应 shrink 锁死（宽 laneCount×12+8）')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-003-1 正常：列分隔为槽内 2px 灰线，表头列名为 ghost Button 承接双击 fit', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const header = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && n.props?.background === 'muted'
    )
    assert(header !== null, '表头行应存在')
    // Gray separator: 2×16 muted Box centered inside each of the 4 header handle slots (D-001)
    const grayLines = allBoxes(header).filter(
      (box) => box.props?.width === 2 && box.props?.height === 16 && box.props?.background === 'muted'
    )
    assert.equal(grayLines.length, 4, '表头 4 个柄槽内应有 2×16 灰线')
    // Six metric column names are pressable ghost buttons carrying the fit tooltip
    for (const name of ['Refs', 'Message', 'Author', 'Date', 'SHA', 'Changes']) {
      const nameButton = view.findAll({ type: 'Button', text: name })[0]
      assert(nameButton !== undefined, `列名按钮 ${name} 应存在`)
      assert.equal(nameButton.props.variant, 'ghost', `列名 ${name} 应为 ghost Button`)
      assert.equal(nameButton.props.tooltip, 'Fit column', `列名 ${name} tooltip 应为自适应列宽文案`)
    }
    // The '│' handle button and the old icon handle are both gone
    assert(
      view.findAll({ type: 'Button', text: '│' }).length === 0,
      '不应再渲染竖线分隔条按钮'
    )
    assert(
      view.findAll({ type: 'IconButton', label: 'Fit column' }).length === 0,
      '不应再渲染图标分隔条'
    )
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-003-3 异常：两次按压不同列名不触发自适应', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const dateName = view.findAll({ type: 'Button', text: 'Date' })[0]
    const refsName = view.findAll({ type: 'Button', text: 'Refs' })[0]
    await view.press(dateName)
    await view.settled()
    await view.press(refsName)
    await view.settled()
    assert.equal(view.persisted.storage['layout.colWidths'], undefined, '跨列双击不应写入覆盖')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-006-1 正常：六个列名 Button + 图形列 Text，时间单元格带 truncate', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Header row: six metric column names render as pressable Buttons (fit target, D-001), the
    // graph column header stays a truncating Text (no fit on the graph column)
    const header = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && n.props?.background === 'muted'
    )
    assert(header !== null, '表头行应存在')
    const headerLabels = collectTexts(header)
    assert.deepEqual(
      headerLabels,
      ['Refs', 'Graph', 'Message', 'Author', 'Date', 'SHA', 'Changes'],
      '七个表头标签应齐（列名为 Button 文本）'
    )
    const headerTextNodes = collectTextNodes(header)
    assert.equal(headerTextNodes.length, 1, '图形列表头保持 Text（其余列名为 Button）')
    assert.equal(headerTextNodes[0].text, 'Graph', '唯一表头 Text 应为图形列')
    assert.equal(headerTextNodes[0].props?.truncate, true, '图形列表头 Text 应带 truncate')
    // Datetime cell truncates
    const datetimeText = view.findAll({ type: 'Text' }).find((element) => element.text === '2026/11/01 10:00')
    assert(datetimeText !== undefined, '时间单元格应渲染')
    assert.equal(datetimeText.props.truncate, true, '时间 Text 应带 truncate')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-006-2 边界：author/message truncate 保持（回归）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const authorText = view.findAll({ type: 'Text' }).find((element) => element.text === '测试作者')
    assert(authorText !== undefined, '作者单元格应渲染')
    assert.equal(authorText.props.truncate, true, '作者 Text 应带 truncate')
    const messageText = view.findAll({ type: 'Text' }).find((element) => element.text === '合并分支')
    assert(messageText !== undefined, '消息单元格应渲染')
    assert.equal(messageText.props.truncate, true, '消息 Text 应带 truncate')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-006-3 异常：空时间单元格渲染占位 – 不报错', async () => {
  await ensureFixture()
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], 'WIP 空时间行树校验零错误')
    const wipRow = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && subtreeText(n).includes('Working changes')
    )
    assert(wipRow !== null, 'WIP 行应存在')
    const wipTexts = subtreeText(wipRow)
    assert(wipTexts.includes('–'), 'WIP 空时间应渲染占位 –')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

test('TC-011-1/2/3 正常+边界+异常：变更列仅数量文本，无三段横条', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // The initial commit changed 1 file → its row carries the count Text '1'
    const initialRow = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && subtreeText(n).includes('初始提交')
    )
    assert(initialRow !== null, '初始提交行应存在')
    const initialTexts = (initialRow.children ?? [])
      .flatMap((child) => (typeof child === 'string' ? [] : collectTexts(child)))
    assert(initialTexts.includes('1'), '变更列应渲染数量文本 1')
    // The merge commit carries zero file changes → '0' renders
    const mergeRow = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && subtreeText(n).includes('合并分支')
    )
    assert(mergeRow !== null, '合并提交行应存在')
    assert(collectTexts(mergeRow).includes('0'), 'files=0 应渲染 0')
    // No ChangesBar ratio segments anywhere: no radius-full height-4 mini Bars
    assert(
      !allBoxes(view.drawnTree()).some((box) => box.props?.height === 4 && box.props?.radius === 'full'),
      '不应再渲染三段比例横条'
    )
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

/** Collect all Text contents inside a subtree (depth-first). */
function collectTexts(node: TreeNode | null | undefined): string[] {
  if (!node || typeof node === 'string') {
    return []
  }
  const out: string[] = []
  for (const child of node.children ?? []) {
    if (typeof child === 'string') {
      out.push(child)
    } else if (child.type === 'Text') {
      out.push(subtreeText(child))
    } else {
      out.push(...collectTexts(child))
    }
  }
  return out
}

/** Collect the Text nodes of a subtree as shallow {text, props} faces (depth-first). */
function collectTextNodes(node: TreeNode | null | undefined): Array<{ text: string; props?: Record<string, unknown> }> {
  if (!node || typeof node === 'string') {
    return []
  }
  const out: Array<{ text: string; props?: Record<string, unknown> }> = []
  for (const child of node.children ?? []) {
    if (typeof child !== 'string' && child.type === 'Text') {
      out.push({ text: subtreeText(child), props: child.props })
    } else {
      out.push(...collectTextNodes(child))
    }
  }
  return out
}

// ---- UI layout revamp 2 — P3: refs single badge, +N expansion, highlight and lane emphasis ----

test('TC-004-1 集成：refs 列单主徽章（预截断 16 字符），无多余 Badge', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    // Merge row: refs = HEAD -> main + main + tag: v1 → single pressable 'main' + '+2'
    const mergeRow = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && subtreeText(n).includes('合并分支')
    )
    assert(mergeRow !== null, '合并提交行应存在')
    const mergeButtons = view.findAll({ type: 'Button' }).filter((b) => b.text === 'main')
    assert(mergeButtons.length > 0, '主徽章 main 应为可按压载体')
    assert.equal(mergeButtons[0].props.variant, 'ghost', '主徽章应为 ghost Button')
    // No second Badge in the merge row's refs cell (the old two-badge render is gone)
    const mergeRowTexts = collectTexts(mergeRow)
    assert(!mergeRowTexts.includes('HEAD'), '不应再渲染第二个 HEAD Badge')
    // Long branch name pre-ellipsized to 15 chars + …
    assert(
      view.findAll({ type: 'Button' }).some((b) => b.text === 'feature/very-lo…'),
      '超长分支名应预截断为 15 字符+…'
    )
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-004-3 集成：点 +N 展开行内全名列表，再点收起，点新行自动收旧行', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Merge row carries HEAD->main + tag v1 beyond the primary → '+2'
    const moreButtons = view.findAll({ type: 'Button' }).filter((b) => /^\+\d+$/.test(String(b.text)))
    assert(moreButtons.length > 0, '+N 数字徽章应存在')
    await view.press(moreButtons[0])
    await view.settled()
    assert.deepEqual(view.errors, [], '展开行树校验零错误')
    // Expanded row lists full ref names as ghost buttons ('HEAD -> main', 'tag: v1'; bare 'main' deduped)
    assert(view.findAll({ type: 'Button' }).some((b) => b.text === 'HEAD -> main'), '展开行应列全名 HEAD -> main')
    assert(view.findAll({ type: 'Button' }).some((b) => b.text === 'tag: v1'), '展开行应列全名 tag: v1')
    // Press again → collapsed
    await view.press(moreButtons[0])
    await view.settled()
    assert(!view.findAll({ type: 'Button' }).some((b) => b.text === 'HEAD -> main'), '再点应收起展开行')
    // Reopen, then open another row's list → the old one collapses (single open)
    await view.press(moreButtons[0])
    await view.settled()
    const otherMore = view.findAll({ type: 'Button' }).filter((b) => /^\+\d+$/.test(String(b.text)))
    const other = otherMore.find((b) => b !== moreButtons[0])
    if (other !== undefined) {
      await view.press(other)
      await view.settled()
      assert(!view.findAll({ type: 'Button' }).some((b) => b.text === 'HEAD -> main'), '点新行应自动收旧行')
    }
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-005-1 集成：点击主徽章高亮该行且其余 lane 变灰，再点取消', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Baseline: no neutral (dimmed) node glyphs of any class (● plain / ◎ merge-fork) and no warning row
    assert(
      view.findAll({ type: 'Text' }).every((element) => !['●', '◎'].includes(element.text) || element.props.tone !== 'neutral'),
      '初始状态不应有变灰节点'
    )
    // Press the 'main' primary badge (merge row) → highlight + lane emphasis
    const mainBadge = view.findAll({ type: 'Button' }).filter((b) => b.text === 'main')[0]
    assert(mainBadge !== undefined, '主徽章应存在')
    await view.press(mainBadge)
    await view.settled()
    assert.deepEqual(view.errors, [], '高亮后树校验零错误')
    // Highlighted row: warning background containing the merge message
    const tree = view.drawnTree()
    assert(boxWithBackgroundContains(tree, 'warning', '合并分支'), '点击徽章后该行应高亮（warning 背景）')
    // Lane emphasis: some non-target node dimmed to neutral
    const neutralNodes = view.findAll({ type: 'Text' }).filter((element) => ['●', '◎'].includes(element.text) && element.props.tone === 'neutral')
    assert(neutralNodes.length > 0, '非目标 lane 节点应变灰（neutral）')
    // Press the same badge again → cancel
    await view.press(mainBadge)
    await view.settled()
    assert(!boxWithBackgroundContains(view.drawnTree(), 'warning', '合并分支'), '再点同目标应取消高亮')
    assert(
      view.findAll({ type: 'Text' }).every((element) => !['●', '◎'].includes(element.text) || element.props.tone !== 'neutral'),
      '取消后不应再有变灰节点'
    )
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-005-3 集成：点列表项高亮并收起展开行', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const moreButtons = view.findAll({ type: 'Button' }).filter((b) => /^\+\d+$/.test(String(b.text)))
    await view.press(moreButtons[0])
    await view.settled()
    const listItem = view.findAll({ type: 'Button' }).find((b) => b.text === 'tag: v1')
    assert(listItem !== undefined, '展开行列表项应存在')
    await view.press(listItem)
    await view.settled()
    assert.deepEqual(view.errors, [], '点击列表项后树校验零错误')
    assert(boxWithBackgroundContains(view.drawnTree(), 'warning', '合并分支'), '点列表项应高亮所在行')
    assert(!view.findAll({ type: 'Button' }).some((b) => b.text === 'HEAD -> main'), '点列表项应收起展开行')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

/** Whether a Box with the given background exists whose subtree text contains needle. */
function boxWithBackgroundContains(root: TreeNode | null, background: string, needle: string): boolean {
  if (!root || typeof root === 'string') {
    return false
  }
  if (root.type === 'Box' && root.props?.background === background && subtreeText(root).includes(needle)) {
    return true
  }
  return (root.children ?? []).some(
    (child) => typeof child !== 'string' && boxWithBackgroundContains(child, background, needle)
  )
}

// ---- Table redesign (DP-20261129-06): handle-slot grid, column-name fit, alignment, refs order,
// no row separators, thin lanes and node classes ----

/** Header row (height 24, muted background). */
function headerRowOf(tree: TreeNode | null | undefined): TreeNode | null {
  return findNode(tree, (n) => n.type === 'Box' && n.props?.height === 24 && n.props?.background === 'muted')
}

/** Data row containing the given message needle (height 24). */
function rowOf(tree: TreeNode | null | undefined, needle: string): TreeNode | null {
  return findNode(tree, (n) => n.type === 'Box' && n.props?.height === 24 && subtreeText(n).includes(needle))
}

/** Elbow row: a text-less height-24 row skeleton carrying the growing column group (excludes the
 *  2px left-edge bars and the 12px LaneGlyph slot boxes, which are also text-less height-24 Boxes). */
function elbowRowOf(tree: TreeNode | null | undefined): TreeNode | null {
  return findNode(tree, (n) => {
    if (n.type !== 'Box' || n.props?.height !== 24 || n.props?.width !== undefined || subtreeText(n) !== '') {
      return false
    }
    return colGroupsOf(n).some((group) => group.props?.grow === true)
  })
}

/** Column-group children of a row skeleton (the paddingX="sm" row Boxes; left group grows). */
function colGroupsOf(row: TreeNode): TreeNode[] {
  return (row.children ?? []).filter(
    (child): child is TreeNode => typeof child !== 'string' && child.type === 'Box' && child.props?.paddingX === 'sm'
  )
}

/** Left (growing) column group of a row skeleton. */
function leftGroupOf(row: TreeNode): TreeNode | null {
  return colGroupsOf(row).find((group) => group.props?.grow === true) ?? null
}

/** Right column group of a row skeleton. */
function rightGroupOf(row: TreeNode): TreeNode | null {
  return colGroupsOf(row).find((group) => group.props?.grow !== true) ?? null
}

/** Direct Box children widths of a column group (non-Box children skipped). */
function widthsOf(group: TreeNode | null): Array<number | undefined> {
  if (!group) {
    return []
  }
  return (group.children ?? [])
    .filter((child): child is TreeNode => typeof child !== 'string' && child.type === 'Box')
    .map((child) => child.props?.width as number | undefined)
}

/** Direct Box children of a node. */
function boxChildrenOf(node: TreeNode | null): TreeNode[] {
  if (!node) {
    return []
  }
  return (node.children ?? []).filter((child): child is TreeNode => typeof child !== 'string' && child.type === 'Box')
}

/** Ordered shallow faces of a node's children ({type, text, props}). */
function childFaces(node: TreeNode | null): Array<{ type?: string; text: string; props?: Record<string, unknown> }> {
  if (!node) {
    return []
  }
  return (node.children ?? [])
    .filter((child): child is TreeNode => typeof child !== 'string')
    .map((child) => ({ type: child.type, text: subtreeText(child), props: child.props }))
}

test('TC-001 正常+边界+异常：三类行骨架共享同一柄槽网格序列', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    // The header must not own private in-flow children anymore
    assert.equal(view.findAll({ type: 'Button', text: '│' }).length, 0, '不应存在竖线柄按钮')
    const tree = view.drawnTree()
    const header = headerRowOf(tree)
    const dataRow = rowOf(tree, '合并分支')
    const elbow = elbowRowOf(tree)
    assert(header !== null, '表头行应存在')
    assert(dataRow !== null, '合并提交数据行应存在')
    assert(elbow !== null, 'elbow 行应存在')
    // TC-001-1: left-group width sequence identical across the three skeletons (the graph width
    // follows the page's laneCount — asserted by equality, not a hard-coded value)
    const leftSeqs = [header, dataRow, elbow].map((row) => widthsOf(leftGroupOf(row)))
    assert.deepEqual(leftSeqs[0], leftSeqs[1], '表头与数据行左组宽度序列应全等')
    assert.deepEqual(leftSeqs[0], leftSeqs[2], '表头与 elbow 行左组宽度序列应全等')
    assert.equal(leftSeqs[0].length, 6, '左组应有 6 个直接子盒（4 列 + 2 槽）')
    assert.equal(leftSeqs[0][0], 150, 'refs 列基准宽 150')
    assert.equal(leftSeqs[0][1], 20, 'refs 后柄槽宽 20')
    assert.equal(typeof leftSeqs[0][2], 'number', '图形列应为定宽盒')
    assert.equal(leftSeqs[0][3], undefined, 'message 列无覆盖时弹性生长（无 width）')
    assert.equal(leftSeqs[0][4], 20, 'author 前柄槽宽 20')
    assert.equal(leftSeqs[0][5], 96, 'author 列基准宽 96')
    // TC-001-2: right-group width sequence identical (elbow included)
    const rightSeqs = [header, dataRow, elbow].map((row) => widthsOf(rightGroupOf(row)))
    assert.deepEqual(rightSeqs[0], rightSeqs[1], '表头与数据行右组宽度序列应全等')
    assert.deepEqual(rightSeqs[0], rightSeqs[2], '表头与 elbow 行右组宽度序列应全等')
    assert.deepEqual(rightSeqs[0], [118, 20, 72, 20, 76], '右组序列 datetime|槽|sha|槽|changes')
    // Exactly two 20px handle slots per group in every skeleton
    for (const row of [header, dataRow, elbow]) {
      assert.equal(widthsOf(leftGroupOf(row)).filter((w) => w === 20).length, 2, '左组应恰含 2 个 20px 柄槽')
      assert.equal(widthsOf(rightGroupOf(row)).filter((w) => w === 20).length, 2, '右组应恰含 2 个 20px 柄槽')
    }
    // TC-001-3: an autofit override shows up in all three skeletons at the same position
    const refsName = view.findAll({ type: 'Button', text: 'Refs' })[0]
    await view.press(refsName)
    await view.settled()
    await view.press(refsName)
    await view.settled()
    const override = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert(typeof override?.refs === 'number', 'refs 覆盖宽度应写入 storage')
    const tree2 = view.drawnTree()
    for (const row of [headerRowOf(tree2), rowOf(tree2, '合并分支'), elbowRowOf(tree2)]) {
      assert(row !== null, '覆盖后三类行骨架应仍存在')
      assert.equal(widthsOf(leftGroupOf(row))[0], override?.refs, '覆盖宽度应在三类行同步出现（无表头私有子元素）')
    }
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-002 正常+边界+异常：表头列名双击 fit 与灰线分隔', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // TC-002-1: double-press the datetime column name → override written and shrink-locked
    const dateName = view.findAll({ type: 'Button', text: 'Date' })[0]
    assert(dateName !== undefined, 'datetime 列名按钮应存在')
    await view.press(dateName)
    await view.settled()
    await view.press(dateName)
    await view.settled()
    const override = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert(typeof override?.datetime === 'number', 'datetime 覆盖宽度应写入 storage')
    const dataRow = rowOf(view.drawnTree(), '合并分支')
    assert(dataRow !== null, '合并提交数据行应存在')
    const datetimeCell = findNode(
      dataRow,
      (n) => n.type === 'Box' && n.props?.width === override?.datetime && n.props?.shrink === false
    )
    assert(datetimeCell !== null, '覆盖激活的 datetime 列应 shrink 锁死定宽')
    // TC-002-2: double again restores the preset; the gray separator line lives in the header slots
    await view.press(dateName)
    await view.settled()
    await view.press(dateName)
    await view.settled()
    const restored = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert.equal(restored?.datetime, undefined, '再双击应还原默认（覆盖移除）')
    const header = headerRowOf(view.drawnTree())
    assert(header !== null, '表头行应存在')
    const grayLines = allBoxes(header).filter(
      (box) => box.props?.width === 2 && box.props?.height === 16 && box.props?.background === 'muted'
    )
    assert.equal(grayLines.length, 4, '表头 4 个柄槽内应有 2×16 灰线')
    // TC-002-3: two presses on different column names do not pair (the earlier restore in this
    // mount may leave an empty persisted object — no key may appear from the cross-press)
    const refsName = view.findAll({ type: 'Button', text: 'Refs' })[0]
    await view.press(dateName)
    await view.settled()
    await view.press(refsName)
    await view.settled()
    const cross = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert.equal(Object.keys(cross ?? {}).length, 0, '跨列双击不应写入覆盖')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-003 正常+边界+异常：列内对齐规则（居中列/靠左列/图形列）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const tree = view.drawnTree()
    const header = headerRowOf(tree)
    const dataRow = rowOf(tree, '合并分支')
    const elbow = elbowRowOf(tree)
    assert(header !== null && dataRow !== null && elbow !== null, '三类行骨架应存在')
    // TC-003-1: datetime/sha/changes header and cell containers are row+center in every skeleton
    for (const row of [header, dataRow, elbow]) {
      const cells = boxChildrenOf(rightGroupOf(row))
      assert.equal(cells.length, 5, '右组应有 5 个直接子盒（3 列 + 2 槽）')
      for (const cell of [cells[0], cells[2], cells[4]]) {
        assert.equal(cell.props?.direction, 'row', '居中列容器应为 direction row')
        assert.equal(cell.props?.justify, 'center', 'datetime/sha/changes 列内容应水平居中')
      }
    }
    // TC-003-2: refs/message/author keep left alignment (no center justify)
    for (const row of [header, dataRow]) {
      const cells = boxChildrenOf(leftGroupOf(row))
      for (const cell of [cells[0], cells[3], cells[5]]) {
        assert.notEqual(cell.props?.justify, 'center', 'refs/message/author 列应保持靠左')
      }
    }
    // TC-003-3: the graph column container centers in all three skeletons at a fixed width
    const graphWidth = widthsOf(leftGroupOf(header))[2]
    for (const row of [header, dataRow, elbow]) {
      const graphCell = boxChildrenOf(leftGroupOf(row))[2]
      assert.equal(graphCell.props?.width, graphWidth, '图形列宽应为 laneCount×12+8（三行一致）')
      assert.equal(graphCell.props?.justify, 'center', '图形列容器应居中')
    }
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-004 正常+边界+异常：refs 单元格子序 主徽章→+N→工作树图标→ahead/behind', async () => {
  await ensureFixture()
  // Dirty file brings the WIP row (Badge-first ordering scenario)
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const tree = view.drawnTree()
    // TC-004-1: merge row refs cell order — primary badge, then '+N', then worktree icon, then
    // ahead/behind text (REQ-004: the icon sits right beside the count, ahead/behind last)
    const mergeRow = rowOf(tree, '合并分支')
    assert(mergeRow !== null, '合并提交行应存在')
    const mergeKids = childFaces(boxChildrenOf(leftGroupOf(mergeRow))[0])
    const idxMain = mergeKids.findIndex((k) => k.type === 'Button' && k.text === 'main')
    const idxMore = mergeKids.findIndex((k) => k.type === 'Button' && /^\+\d+$/.test(k.text))
    const idxIcon = mergeKids.findIndex((k) => k.type === 'IconButton')
    const idxAhead = mergeKids.findIndex((k) => k.type === 'Text' && /[↑↓]/.test(k.text))
    assert(idxMain >= 0, '主徽章 main 应存在')
    assert(idxMore >= 0, '+N 数字标应存在')
    assert.ok(idxMain < idxMore, '主徽章应在 +N 之前')
    if (idxIcon >= 0) {
      assert.ok(idxMore < idxIcon, '工作树图标应在 +N 之后')
    }
    if (idxAhead >= 0) {
      assert.ok((idxIcon >= 0 ? idxIcon : idxMore) < idxAhead, 'ahead/behind 应在图标之后（最末）')
    }
    // TC-004-2: feature row without +N / icon / ahead keeps the remaining order intact
    const featRow = rowOf(tree, '分支提交')
    assert(featRow !== null, '分支提交行应存在')
    const featKids = childFaces(boxChildrenOf(leftGroupOf(featRow))[0])
    assert(featKids.some((k) => k.type === 'Button' && k.text === 'feature/very-lo…'), '超长分支名主徽章应存在')
    assert(!featKids.some((k) => k.type === 'Button' && /^\+\d+$/.test(k.text)), '无 +N 时不应渲染数字标')
    // TC-004-3: WIP row renders the Badge first and nothing out of order behind it
    const wipRow = rowOf(tree, 'Working changes')
    assert(wipRow !== null, 'WIP 行应存在')
    const wipKids = childFaces(boxChildrenOf(leftGroupOf(wipRow))[0])
    assert.equal(wipKids[0]?.type, 'Badge', 'WIP 行 Badge 应居首')
    await view.unmount()
    stop()
  } finally {
    await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
    await cleanup()
    ready = false
  }
})

test('TC-005 正常+边界+异常：行间分隔线删除，分页区完好', async () => {
  await ensureFixture()
  // Dirty file → WIP row + elbows + multiple rows all present (ruling 1A scenario)
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const boxes = allBoxes(view.drawnTree())
    // TC-005-1: no height-1 separator skeleton anywhere
    const separators = boxes.filter((box) => box.props?.height === 1 && box.props?.direction === 'row')
    assert.equal(separators.length, 0, '不应存在行分隔线骨架')
    // TC-005-2: muted 1px boxes shrink to exactly the upper/lower region divider
    const muted1px = boxes.filter((box) => box.props?.height === 1 && box.props?.background === 'muted')
    assert.equal(muted1px.length, 1, '仅上下区分隔条保留 1 条 1px muted')
    // TC-005-3: pagination area unaffected — every row of the single page still renders (header,
    // WIP + 4 commits, at least one elbow) and no load buttons appear for a fully-loaded page
    const tree = view.drawnTree()
    assert(headerRowOf(tree) !== null, '表头骨架应存在')
    for (const message of ['Working changes', '合并分支', '主线提交二', '分支提交', '初始提交']) {
      assert(rowOf(tree, message) !== null, `数据行 ${message} 应完整渲染`)
    }
    assert(elbowRowOf(tree) !== null, 'elbow 骨架行应存在')
    await view.unmount()
    stop()
  } finally {
    await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
    await cleanup()
    ready = false
  }
})

test('TC-006 正常+边界+异常：2px 细线与节点分级（◎ merge/分叉、● 普通、○ WIP）', async () => {
  await ensureFixture()
  // Dirty file → WIP row (○ node class present)
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const boxes = allBoxes(view.drawnTree())
    // TC-006-1: lane verticals render as 2px solid Box segments (3px is gone)
    assert(boxes.some((box) => box.props?.width === 2 && box.props?.height === 24), 'lane 竖线应渲染为 2×24 实线 Box')
    assert(!boxes.some((box) => box.props?.width === 3 && box.props?.height === 24), '不应再有 3px 竖线')
    // TC-006-2: node classes — merge (≥2 parents) and fork (≥2 children) '◎', plain '●', WIP '○'.
    // Fixture topology (git log order): the second mainline commit is the fork base (the branch
    // and the merge both descend from it), the root commit is the plain dot, and the dirty
    // worktree's WIP row heads the page
    const texts = view.findAll({ type: 'Text' })
    assert(texts.some((element) => element.text === '◎'), 'merge/分叉节点应渲染 ◎')
    assert(texts.some((element) => element.text === '●'), '普通节点应渲染 ●')
    assert(texts.some((element) => element.text === '○'), 'WIP 节点应渲染 ○')
    const mergeRow = rowOf(view.drawnTree(), '合并分支')
    assert(mergeRow !== null && collectTexts(mergeRow).includes('◎'), 'merge 行（≥2 父）节点应为 ◎')
    const forkRow = rowOf(view.drawnTree(), '主线提交二')
    assert(forkRow !== null && collectTexts(forkRow).includes('◎'), '分叉点（children≥2）节点应为 ◎')
    const plainRow = rowOf(view.drawnTree(), '初始提交')
    assert(
      plainRow !== null && collectTexts(plainRow).includes('●') && !collectTexts(plainRow).includes('◎'),
      '根提交行（普通）节点应为 ●'
    )
    // TC-006-3: dimExceptLane keeps non-target lanes neutral without errors (◎ included)
    const featBadge = view.findAll({ type: 'Button' }).filter((b) => b.text === 'feature/very-lo…')[0]
    assert(featBadge !== undefined, 'feature 主徽章应存在')
    await view.press(featBadge)
    await view.settled()
    assert.deepEqual(view.errors, [], 'lane 强调下树校验零错误')
    assert(
      view.findAll({ type: 'Text' }).some((element) => element.text === '◎' && element.props.tone === 'neutral'),
      '非目标 lane 的 ◎ 节点应变灰（neutral）'
    )
    await view.unmount()
    stop()
  } finally {
    await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
    await cleanup()
    ready = false
  }
})
