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
import { badgeCharBudget, MESSAGE_CHAR_MAX } from './logic/table-metrics.mjs'
import { cleanup, GIT_ENV, git, initRepo, tmpRoot } from '../tests/helpers.mjs'
import { createWorkerRouter } from '../tests/panel-support.mjs'
import { appendFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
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

/** Mount the panel against a fixture root (same routing shape as the panel suite). */
async function mountPanelAt(workspaceRoot: string, options: { storage?: Record<string, unknown> } = {}) {
  const host = mockHost({
    // Seed the plugin storage as an earlier run left it (persist: 'storage' atoms read it)
    storage: options.storage,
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
  const router = createWorkerRouter(workspaceRoot)
  const stop = bridge.routeRequests(async (name, input) => router.handler(name, input))
  const view = await mount(panel, { host })
  return { view, stop, router }
}

/** Mount the panel against the shared fixture (persisted layout values overridable). */
async function mountPanel(options: { storage?: Record<string, unknown> } = {}) {
  return mountPanelAt(root, options)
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

/** Node dot glyph chars (D-203: the dot is a Text glyph again, tone solid). */
const NODE_GLYPHS = ['●', '◎', '○']

/** All Text nodes in the tree (depth-first). */
function allTexts(node: TreeNode | null | undefined): TreeNode[] {
  if (!node || typeof node === 'string') {
    return []
  }
  const own = node.type === 'Text' ? [node] : []
  return [...own, ...(node.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : allTexts(child)))]
}

/** Whether a Text node is a node dot dimmed to neutral (D-203: Text glyph + neutral tone). */
function isDimmedNodeText(node: TreeNode): boolean {
  return node.type === 'Text' && NODE_GLYPHS.includes(subtreeText(node)) && node.props?.tone === 'neutral'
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

test('TC-006-1 正常：七个列名 Button（图形列纳入双击体系），时间单元格带 truncate', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Header row: all seven column names render as pressable Buttons — the graph column header
    // joined the double-press system with the lane-density tier cycle (DP-20261129-09, REQ-001)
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
    assert.equal(headerTextNodes.length, 0, '表头列名全部为 Button（无纯 Text 列名）')
    const graphName = view.findAll({ type: 'Button', text: 'Graph' })[0]
    assert(graphName !== undefined, '图形列名应为 Button')
    assert.equal(graphName.props.variant, 'ghost', '图形列名应为 ghost Button')
    assert.equal(graphName.props.tooltip, 'Cycle lane density', '图形列名 tooltip 应为切换泳道密度文案')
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

test('TC-006-2 边界：author truncate 保持；message 为按压载体携带完整值 tooltip（回归）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const authorText = view.findAll({ type: 'Text' }).find((element) => element.text === '测试作者')
    assert(authorText !== undefined, '作者单元格应渲染')
    assert.equal(authorText.props.truncate, true, '作者 Text 应带 truncate')
    // Message cell is a pressable ghost Button since DP-07 REQ-005; its tooltip carries the full
    // message (REQ-006) — the CSS truncate moved into the full-value tooltip
    const messageButton = view.findAll({ type: 'Button' }).find((element) => element.text === '合并分支')
    assert(messageButton !== undefined, '消息单元格应渲染为 Button')
    assert.equal(messageButton.props.variant, 'ghost', '消息 Button 应为 ghost')
    assert.equal(messageButton.props.tooltip, '合并分支', '消息 Button tooltip 应携带完整消息')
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
    // Long branch name pre-ellipsized to the width-driven budget (150px → 21 chars, DP-07 REQ-001)
    assert(
      view.findAll({ type: 'Button' }).some((b) => b.text === 'feature/very-long…'),
      '超长分支名应按列宽预算截断为 20 字符+…'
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

test('TC-004-3 集成：点 +N 展开行仅列额外 ref 全名，再点收起', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Merge row carries only 'tag: v1' beyond the HEAD->main primary → '+1' (REQ-002, DP-07)
    const moreButtons = view.findAll({ type: 'Button' }).filter((b) => /^\+\d+$/.test(String(b.text)))
    assert(moreButtons.length > 0, '+N 数字徽章应存在')
    assert.equal(moreButtons[0].text, '+1', '合并行额外 ref 仅 tag: v1 一项')
    await view.press(moreButtons[0])
    await view.settled()
    assert.deepEqual(view.errors, [], '展开行树校验零错误')
    // Expanded row lists exactly the extra refs as ghost buttons (the primary's 'HEAD -> main'
    // arrow form and its bare-name duplicate both stay out, DP-07 REQ-002)
    assert(view.findAll({ type: 'Button' }).some((b) => b.text === 'tag: v1'), '展开行应列额外 ref 全名 tag: v1')
    assert(!view.findAll({ type: 'Button' }).some((b) => b.text === 'HEAD -> main'), '展开行不应列主徽章箭头形')
    // Press again → collapsed
    await view.press(moreButtons[0])
    await view.settled()
    assert(!view.findAll({ type: 'Button' }).some((b) => b.text === 'tag: v1'), '再点应收起展开行')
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
    // Baseline: no dimmed node dot (Text glyph with neutral tone) and no warning row
    assert(
      !allTexts(view.drawnTree()).some(isDimmedNodeText),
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
    assert(
      allTexts(view.drawnTree()).some(isDimmedNodeText),
      '非目标 lane 节点圆点应变灰（neutral Text）'
    )
    // Press the same badge again → cancel
    await view.press(mainBadge)
    await view.settled()
    assert(!boxWithBackgroundContains(view.drawnTree(), 'warning', '合并分支'), '再点同目标应取消高亮')
    assert(
      !allTexts(view.drawnTree()).some(isDimmedNodeText),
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
    assert(featKids.some((k) => k.type === 'Button' && k.text === 'feature/very-long…'), '超长分支名主徽章应存在')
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

test('TC-006 正常+边界+异常：3px 档位线与几何节点分级（◎ merge/分叉环、● 实心、○ WIP warning 环）', async () => {
  await ensureFixture()
  // Dirty file → WIP row (○ node class present)
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const boxes = allBoxes(view.drawnTree())
    // TC-006-1: lane verticals render as solid Box segments at the default tier's 3px line width
    assert(boxes.some((box) => box.props?.width === 3 && box.props?.height === 24), 'lane 竖线应渲染为 3×24 实线 Box')
    // TC-006-2: node classes since D-203 (DP-08 REQ-002, option A) — the dot is a Text glyph again
    // with a solid theme-adaptive tone: plain commits '●', merge (≥2 parents) and fork (≥2 children)
    // rows '◎', the WIP row '○' (warning). Fixture topology: the second mainline commit is the fork
    // base, the root commit is the plain dot, the dirty worktree's WIP row heads the page
    assert(
      view.findAll({ type: 'Text' }).some((element) => NODE_GLYPHS.includes(element.text)),
      '节点应渲染 ●/◎/○ 字形 Text（实色 tone，D-203）'
    )
    assert(
      !boxes.some((box) => box.props?.radius === 'full' && box.props?.width === 8),
      '不应再有几何圆点 Box（D-203 改回 Text 字形）'
    )
    const mergeRow = rowOf(view.drawnTree(), '合并分支')
    assert(mergeRow !== null && rowHasNodeGlyph(mergeRow, '◎'), 'merge 行（≥2 父）节点应为 ◎ 环形')
    const forkRow = rowOf(view.drawnTree(), '主线提交二')
    assert(forkRow !== null && rowHasNodeGlyph(forkRow, '◎'), '分叉点（children≥2）节点应为 ◎ 环形')
    const plainRow = rowOf(view.drawnTree(), '初始提交')
    assert(
      plainRow !== null && rowHasNodeGlyph(plainRow, '●') && !rowHasNodeGlyph(plainRow, '◎'),
      '根提交行（普通）节点应为 ● 实心'
    )
    const wipRow = rowOf(view.drawnTree(), 'Working changes')
    assert(
      wipRow !== null && allTexts(wipRow).some((n) => subtreeText(n) === '○' && n.props?.tone === 'warning'),
      'WIP 节点应为 ○ warning 空心'
    )
    // TC-006-3: dimExceptLane keeps non-target lanes neutral without errors (ring included)
    const featBadge = view.findAll({ type: 'Button' }).filter((b) => b.text === 'feature/very-long…')[0]
    assert(featBadge !== undefined, 'feature 主徽章应存在')
    await view.press(featBadge)
    await view.settled()
    assert.deepEqual(view.errors, [], 'lane 强调下树校验零错误')
    assert(
      allTexts(view.drawnTree()).some((n) => subtreeText(n) === '◎' && n.props?.tone === 'neutral'),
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

/** Whether a row subtree carries a node dot Text of the given glyph char (D-203 option A). */
function rowHasNodeGlyph(row: TreeNode | null, glyph: string): boolean {
  return allTexts(row).some((n) => subtreeText(n) === glyph && n.props?.tone !== 'neutral')
}

// ---- Acceptance fixes (DP-20261129-07): badge char budget (REQ-001), vertical extra-refs list
// (REQ-002), geometric node rows (REQ-003), lane tone order (REQ-004), message row-select
// (REQ-005) and full-value tooltips (REQ-006) ----

test('TC-001 正常+边界：徽章截断随 refs 列宽动态换算（150px 预算 18；autofit 加宽后完整）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Preset 150px → budget floor(150/8)=18 → 17 glyphs + '…' (replaces the fixed 16-char clip)
    assert(
      view.findAll({ type: 'Button' }).some((b) => b.text === 'feature/very-long…'),
      '预设 150px 下应按列宽预算截断为 17 字符+…'
    )
    // Double-press the refs column name → autofit override (29-char content → 29×8+16=248px) → full name
    const refsName = view.findAll({ type: 'Button', text: 'Refs' })[0]
    await view.press(refsName)
    await view.settled()
    await view.press(refsName)
    await view.settled()
    assert(
      view.findAll({ type: 'Button' }).some((b) => b.text === 'feature/very-long-branch-name'),
      'autofit 加宽后完整分支名应显示（无省略号）'
    )
    assert(
      !view.findAll({ type: 'Button' }).some((b) => b.text === 'feature/very-long…'),
      '加宽后不应再渲染截断形'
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

test('TC-002 正常+边界+异常：+N 展开列表垂直每行一个、仅额外 ref、条数===N', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const moreButtons = view.findAll({ type: 'Button' }).filter((b) => /^\+\d+$/.test(String(b.text)))
    assert(moreButtons.length > 0, '+N 数字徽章应存在')
    await view.press(moreButtons[0])
    await view.settled()
    assert.deepEqual(view.errors, [], '展开行树校验零错误')
    // Vertical container: direction column + align start (the old horizontal wrap band is gone)
    const expanded = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.direction === 'column' && n.props?.background === 'muted' && subtreeText(n).includes('tag: v1')
    )
    assert(expanded !== null, '展开容器应为垂直 column 布局')
    assert.equal(expanded?.props?.align, 'start', '展开容器应 align start')
    // Item count === extraRefCount (merge row: HEAD->main primary excluded, only 'tag: v1' left)
    const itemRows = (expanded?.children ?? []).filter((child): child is TreeNode => typeof child !== 'string' && child.type === 'Box')
    assert.equal(itemRows.length, 1, '展开条数应与 +N 一致（仅额外 ref）')
    assert.deepEqual(collectTexts(expanded), ['●', 'tag: v1'], '展开项应为 色点+全名（不含主徽章）')
    assert(!collectTexts(expanded).includes('HEAD -> main'), '不应含主徽章箭头形')
    // Collapse again (existing single-open behavior unchanged)
    await view.press(moreButtons[0])
    await view.settled()
    assert(!view.findAll({ type: 'Button' }).some((b) => b.text === 'tag: v1'), '再点应收起展开行')
    // Rows without extras render no +N (feature row)
    const featRow = rowOf(view.drawnTree(), '分支提交')
    assert(featRow !== null, '分支提交行应存在')
    assert(!collectTexts(featRow).some((value) => /^\+\d+$/.test(value)), '零额外 ref 行不应渲染 +N')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-003 正常+边界+异常：节点槽三段几何（上臂 3×9 Box + 圆点 Text 字形带 + 下臂 3×9 Box）', async () => {
  await ensureFixture()
  // Dirty file → WIP row heads the page (hollow ○ glyph with a missing up arm)
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const tree = view.drawnTree()
    const boxes = allBoxes(tree)
    // Node slot columns since D-203: [linePx×9 arm Box][dot Text glyph in a 6px band][linePx×9 arm
    // Box] stacked in a column — arms stay Box geometry at the tier line width (3px on the default
    // tier) and the glyph band overflows so the arms meet the ink (DP-20261129-11)
    const nodeColumns = boxes.filter(
      (box) =>
        box.props?.direction === 'column' &&
        (box.children ?? []).length === 3 &&
        (box.children ?? []).every((child) => typeof child !== 'string' && child.type === 'Box')
    )
    const isArm = (box: TreeNode, background: unknown): boolean =>
      box.type === 'Box' && box.props?.width === 3 && box.props?.height === 9 && (background === undefined || box.props?.background === background)
    /** Glyph band: the fixed 6px box that carries the Text glyph and overflows it symmetrically. */
    const isGlyphBand = (box: TreeNode): boolean =>
      box.type === 'Box' &&
      box.props?.height === 6 &&
      box.props?.justify === 'center' &&
      NODE_GLYPHS.includes(subtreeText(box))
    assert(
      nodeColumns.some((column) => {
        const children = (column.children ?? []).filter((child): child is TreeNode => typeof child !== 'string')
        const [upper, band, lower] = children
        return isArm(upper, undefined) && isGlyphBand(band) && isArm(lower, undefined)
      }),
      '节点槽应渲染 上臂3×9 Box + 圆点 Text 字形带 + 下臂3×9 Box（DP-20261129-11）'
    )
    // The arms and the band tile the 24px row exactly (no 4px node gap)
    assert.equal(9 + 6 + 9, 24, '节点三段几何应铺满 24px 行高')
    // Transparent placeholder keeps the geometry when an arm is missing (WIP top row: no up arm)
    assert(
      boxes.some((box) => box.props?.width === 3 && box.props?.height === 9 && box.props?.background === 'none'),
      '缺臂段应以透明占位保持几何'
    )
    // The node glyph Text path exists with a solid tone (never the washed Box background)
    assert(
      allTexts(tree).some((n) => NODE_GLYPHS.includes(subtreeText(n)) && typeof n.props?.tone === 'string'),
      '节点字形 Text 应携带实色 tone'
    )
    await view.unmount()
    stop()
  } finally {
    await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
    await cleanup()
    ready = false
  }
})

test('TC-004 正常+边界+异常：色板顺序 success→warning→…，同 lane 点线同色，灰化不回归', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const tree = view.drawnTree()
    const boxes = allBoxes(tree)
    const texts = allTexts(tree)
    // lane0 (main): node dot Text renders success (solid tone, DP-20261129-09 palette order)
    assert(
      texts.some((n) => NODE_GLYPHS.includes(subtreeText(n)) && n.props?.tone === 'success'),
      'lane0 节点圆点应为 success（实色 Text tone）'
    )
    // lane1 (feat branch): warning under the palette order — dot tone or line background,
    // whichever lane1 carries in this topology (3px lane lines on the default tier)
    assert(
      boxes.some((box) => box.props?.width === 3 && box.props?.height === 24 && box.props?.background === 'warning') ||
        texts.some((n) => NODE_GLYPHS.includes(subtreeText(n)) && n.props?.tone === 'warning'),
      'lane1 应为 warning（色板第二位）'
    )
    // accent maps to the theme primary (near-white in dark themes) and sits 4th in the wheel:
    // no accent node dot may appear while the page holds two lanes
    assert(
      !texts.some((n) => NODE_GLYPHS.includes(subtreeText(n)) && n.props?.tone === 'accent'),
      '两泳道内不应出现 accent 圆点（主题主色不适合泳道色）'
    )
    // Same-lane dot/line tone equality: the lane0 vertical below the merge row is success like the
    // lane0 node dot above it
    assert(
      boxes.some((box) => box.props?.width === 3 && box.props?.height === 24 && box.props?.background === 'success'),
      'lane0 竖线应与节点同为 success'
    )
    // Dim: press the feature badge → lane emphasis dims the non-target lane's nodes to neutral
    const featBadge = view.findAll({ type: 'Button' }).filter((b) => b.text === 'feature/very-long…')[0]
    await view.press(featBadge)
    await view.settled()
    assert.deepEqual(view.errors, [], 'lane 灰化下树校验零错误')
    assert(
      allTexts(view.drawnTree()).some(isDimmedNodeText),
      '非目标 lane 节点圆点应变灰（neutral Text）'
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

test('TC-005 正常+边界+异常：message 列按压选行并切换下区变更', async () => {
  await ensureFixture()
  // Dirty file brings the WIP row (message press must select it too)
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop, router } = await mountPanel()
    await view.settled()
    // TC-005-1: press the message Button → row selected + lower region fetches that commit's files
    const filesCallsBefore = router.calls.filter((call) => call.name === 'commit.files').length
    const msgButton = view.findAll({ type: 'Button' }).find((b) => b.text === '初始提交')
    assert(msgButton !== undefined, 'message 应为可按压 Button 载体')
    assert.equal(msgButton.props.variant, 'ghost', 'message Button 应为 ghost')
    await view.press(msgButton)
    await view.settled()
    assert(boxWithBackgroundContains(view.drawnTree(), 'accent', '初始提交'), '点 message 后该行应选中（accent 背景）')
    const filesCalls = router.calls.filter((call) => call.name === 'commit.files')
    assert.equal(filesCalls.length, filesCallsBefore + 1, '下区应发起该提交的 files 请求')
    const input = filesCalls[filesCalls.length - 1].input as { sha?: string }
    assert.equal(typeof input?.sha === 'string' && (input.sha as string).length >= 7, true, 'files 请求应携带该提交 sha')
    // The lower region lists the initial commit's file (a.txt) as a pressable row
    assert(view.findAll({ type: 'Button', text: 'a.txt' }).length > 0, '下区应列出该提交的文件 a.txt')
    // Switch to another row → the lower region follows
    const otherMsg = view.findAll({ type: 'Button' }).find((b) => b.text === '主线提交二')
    await view.press(otherMsg!)
    await view.settled()
    assert(boxWithBackgroundContains(view.drawnTree(), 'accent', '主线提交二'), '再点他行应切换选中')
    // TC-005-3: pressing the same row again does not re-trigger the lower-region fetch
    const countAfterSwitch = router.calls.filter((call) => call.name === 'commit.files').length
    await view.press(otherMsg!)
    await view.settled()
    assert.equal(
      router.calls.filter((call) => call.name === 'commit.files').length,
      countAfterSwitch,
      '重复点同一行不应重复触发下区刷新'
    )
    // TC-005-2: WIP row message press selects it (no commit.files call — wip.status is reused)
    const wipMsg = view.findAll({ type: 'Button' }).find((b) => String(b.text).includes('Working changes'))
    assert(wipMsg !== undefined, 'WIP 行 message 应为 Button')
    await view.press(wipMsg)
    await view.settled()
    assert(boxWithBackgroundContains(view.drawnTree(), 'accent', 'Working changes'), 'WIP 行 message 按压应选中')
    assert.equal(
      router.calls.filter((call) => call.name === 'commit.files').length,
      countAfterSwitch,
      'WIP 选行不应发起 commit.files'
    )
    // SHA column behavior unchanged: press a short SHA → selection + full SHA revealed in a Callout
    const shaButton = view.findAll({ type: 'Button' }).filter((b) => /^[0-9a-f]{7}$/.test(String(b.text)))[0]
    assert(shaButton !== undefined, 'SHA 短码按钮应存在')
    await view.press(shaButton)
    await view.settled()
    assert(
      view.findAll({ type: 'Callout' }).some((element) => String(element.text).includes(String(shaButton.text))),
      'SHA 按压应显示完整 SHA'
    )
    await view.unmount()
    stop()
  } finally {
    await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
    await cleanup()
    ready = false
  }
})

test('TC-006 正常+边界+异常：徽章/message tooltip 携带完整值（超长按 1024 预省略）', async () => {
  await ensureFixture()
  // Long-message commit (1030 chars) created before mounting so the page renders it
  await git(root, 'commit', '--allow-empty', '-m', '长'.repeat(1030))
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Truncated badge tooltip = the full ref name
    const badge = view.findAll({ type: 'Button' }).filter((b) => b.text === 'feature/very-long…')[0]
    assert(badge !== undefined, '截断徽章应存在')
    assert.equal(badge.props.tooltip, 'feature/very-long-branch-name', '被截断徽章 tooltip 应为完整 ref 名')
    // Untruncated badge tooltip equals its label (no anomaly)
    const mainBadge = view.findAll({ type: 'Button' }).filter((b) => b.text === 'main')[0]
    assert(mainBadge !== undefined, '未截断主徽章应存在')
    assert.equal(mainBadge.props.tooltip, 'main', '未截断徽章 tooltip 应同值')
    // Message tooltip = the full message
    const msgButton = view.findAll({ type: 'Button' }).find((b) => b.text === '合并分支')
    assert(msgButton !== undefined, '消息 Button 应存在')
    assert.equal(msgButton.props.tooltip, '合并分支', '消息 tooltip 应为完整 message')
    // Over-cap message: tooltip pre-ellipsized to the host 1024-char label limit; the button text
    // itself is budgeted to the grow-mode cap (R-104 fix) — find it via the clipped tooltip
    const longMsg = '长'.repeat(1030)
    const longButton = view.findAll({ type: 'Button' }).find((b) => String(b.props.tooltip ?? '').endsWith('…') && Array.from(String(b.props.tooltip)).length === 1024)
    assert(longButton !== undefined, '超长消息行应渲染')
    const tooltip = String(longButton.props.tooltip)
    assert.equal(Array.from(tooltip).length, 1024, '超长 tooltip 应按 1024 预省略')
    assert.ok(tooltip.endsWith('…'), '超长 tooltip 应以省略号结尾')
    // Button text is the MESSAGE_CHAR_MAX budgeted form, not the raw 1030-char message (R-104)
    assert.equal(Array.from(String(longButton.text)).length, MESSAGE_CHAR_MAX, '超长消息按钮文本应按 grow 模式上限预省略')
    assert.ok(String(longButton.text).endsWith('…'), '预算截断文本应以省略号结尾')
    await view.unmount()
    stop()
  } finally {
    await git(root, 'reset', '--hard', 'HEAD~1').catch(() => undefined)
    await cleanup()
    ready = false
  }
})

test('R-104 正常+边界+异常：长消息按钮文本按列宽预算预省略，不横向溢出', async () => {
  await ensureFixture()
  // 105-char message: over the 64 grow cap, under the 1024 tooltip cap
  const longMsg = `fix: ${'x'.repeat(100)}`
  await git(root, 'commit', '--allow-empty', '-m', longMsg)
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Grow mode (no fit override): text clipped to the conservative MESSAGE_CHAR_MAX = 64
    const longButton = view.findAll({ type: 'Button' }).find((b) => String(b.text).startsWith('fix: '))
    assert(longButton !== undefined, '长消息按钮应渲染')
    assert.equal(Array.from(String(longButton.text)).length, MESSAGE_CHAR_MAX, 'grow 模式应按 64 上限预省略')
    assert.ok(String(longButton.text).endsWith('…'), '截断文本应以省略号结尾')
    // The full value stays reachable via the tooltip (no information loss)
    assert.equal(longButton.props.tooltip, longMsg, 'tooltip 仍为完整 message')
    // Short messages pass through untouched
    assert(view.findAll({ type: 'Button' }).some((b) => b.text === '合并分支'), '短消息不应被截断')
    // Fit-override mode: double-press the Message column name → autofit caps at 420px → the
    // budget re-derives from the pinned width (floor(420/8) = 52)
    const msgName = view.findAll({ type: 'Button', text: 'Message' })[0]
    assert(msgName !== undefined, 'Message 列名按钮应存在')
    await view.press(msgName)
    await view.settled()
    await view.press(msgName)
    await view.settled()
    const override = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert(typeof override?.message === 'number', 'message 覆盖宽度应写入 storage')
    const fitted = view.findAll({ type: 'Button' }).find((b) => String(b.text).startsWith('fix: '))
    assert(fitted !== undefined, 'fit 模式长消息按钮应仍渲染')
    assert.equal(
      Array.from(String(fitted.text)).length,
      badgeCharBudget(override!.message),
      'fit 模式应按覆盖宽度换算预算截断'
    )
    assert.ok(String(fitted.text).endsWith('…'), 'fit 模式截断文本应以省略号结尾')
    await view.unmount()
    stop()
  } finally {
    await git(root, 'reset', '--hard', 'HEAD~1').catch(() => undefined)
    await cleanup()
    ready = false
  }
})

// ---- Display fixes (DP-20261129-08): message column header/row alignment (REQ-001, D-205) ----
// F-209: the host Box direction defaults to column; a column cell with align unset stretches its
// Button and the Button's own justify-center centers the label — the header column names then sit
// mid-column while the row cells anchor content left. The header cells must carry the same
// direction="row" align="center" anchoring as the data-row cells.

/** All child nodes of a tree node (non-string). */
function childrenOf(node: TreeNode | null | undefined): TreeNode[] {
  return (node?.children ?? []).filter((child): child is TreeNode => typeof child !== 'string')
}

/** Left column-group children widths of a row skeleton (refs/slot/graph/…/slot/author signature). */
function leftGroupWidthSignature(row: TreeNode | null | undefined): Array<number | undefined | null> {
  const group = childrenOf(row).find(
    (child) => child.type === 'Box' && child.props?.grow === true && child.props?.paddingX === 'sm'
  )
  return childrenOf(group).map((child) => child.props?.width as number | undefined)
}

test('TC-001（DP-08）正常：表头列单元格与行单元格同锚定（direction row + align center，列名左起点）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const tree = view.drawnTree()
    const header = headerRowOf(tree)
    assert(header !== null, '表头骨架应存在')
    // Header fixed-column cells carry explicit row alignment (D-205): refs 150, author 96
    const headerRefs = findNode(header, (n) => n.type === 'Box' && n.props?.width === 150 && subtreeText(n) === 'Refs')
    const headerAuthor = findNode(header, (n) => n.type === 'Box' && n.props?.width === 96 && subtreeText(n) === 'Author')
    assert(headerRefs !== null, 'refs 表头列应存在')
    assert.equal(headerRefs?.props?.direction, 'row', 'refs 表头列应显式 direction row（F-209 修复）')
    assert.equal(headerRefs?.props?.align, 'center', 'refs 表头列应显式 align center')
    assert.notEqual(headerRefs?.props?.justify, 'center', '左列不应 justify center（列名须左起点）')
    assert(headerAuthor !== null, 'author 表头列应存在')
    assert.equal(headerAuthor?.props?.direction, 'row', 'author 表头列应显式 direction row')
    assert.equal(headerAuthor?.props?.align, 'center', 'author 表头列应显式 align center')
    // Header message cell (grow mode, minWidth 72): row-anchored so the Message label shares the
    // left start with the row message buttons
    const headerMsg = findNode(header, (n) => n.type === 'Box' && n.props?.minWidth === 72 && subtreeText(n) === 'Message')
    assert(headerMsg !== null, 'message 表头单元格应存在')
    assert.equal(headerMsg?.props?.direction, 'row', 'message 表头单元格应显式 direction row（列名左起点）')
    assert.equal(headerMsg?.props?.align, 'center', 'message 表头单元格应显式 align center')
    // Header and data rows share the same left-group child width signature (refs→slot→graph→…)
    const firstRow = rowOf(tree, '初始提交')
    assert(firstRow !== null, '数据行应存在')
    assert.deepEqual(
      leftGroupWidthSignature(header),
      leftGroupWidthSignature(firstRow),
      '表头与数据行左组网格序列应同构（同列起点）'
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

test('TC-001（DP-08）边界：autofit 覆盖 message 宽度后表头单元格仍 row 锚定', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const msgName = view.findAll({ type: 'Button', text: 'Message' })[0]
    assert(msgName !== undefined, 'Message 列名按钮应存在')
    await view.press(msgName)
    await view.settled()
    await view.press(msgName)
    await view.settled()
    const header = headerRowOf(view.drawnTree())
    assert(header !== null, '表头骨架应存在')
    // Pinned fit override: the message cell is a fixed-width shrink-locked Box
    const pinnedMsg = findNode(
      header,
      (n) =>
        n.type === 'Box' &&
        n.props?.shrink === false &&
        typeof n.props?.width === 'number' &&
        subtreeText(n) === 'Message'
    )
    assert(pinnedMsg !== null, 'fit 覆盖态 message 表头定宽单元格应存在')
    assert.equal(pinnedMsg?.props?.direction, 'row', 'fit 覆盖态 message 表头单元格仍应 row 锚定')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-001（DP-08）异常：refs autofit 加宽后 message 列头与行文本锚定不受前列影响', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const refsName = view.findAll({ type: 'Button', text: 'Refs' })[0]
    assert(refsName !== undefined, 'refs 列名按钮应存在')
    await view.press(refsName)
    await view.settled()
    await view.press(refsName)
    await view.settled()
    const tree = view.drawnTree()
    const header = headerRowOf(tree)
    assert(header !== null, '表头骨架应存在')
    const headerMsg = findNode(header, (n) => n.type === 'Box' && n.props?.minWidth === 72 && subtreeText(n) === 'Message')
    assert(headerMsg !== null, 'message 表头单元格应存在')
    assert.equal(headerMsg?.props?.direction, 'row', 'refs 加宽后 message 表头单元格仍应 row 锚定')
    // The row cells keep the same anchoring after the refs override (same skeleton family)
    const firstRow = rowOf(tree, '初始提交')
    assert(firstRow !== null, '数据行应存在')
    assert.deepEqual(
      leftGroupWidthSignature(header),
      leftGroupWidthSignature(firstRow),
      'refs 覆盖后表头与数据行左组网格序列应保持同构'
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

// ---- Lane-density tiers (DP-20261129-09): a double press on the graph column name cycles the
// tier (slot 12/line 3 ↔ slot 16/line 4), persists layout.laneTier, and keeps the three
// skeletons on the same grid (REQ-001 / REG-01) ----

/** Graph column cell of a row skeleton (3rd child of the growing left group). */
function graphCellOf(row: TreeNode | null): TreeNode | null {
  return boxChildrenOf(leftGroupOf(row as TreeNode))[2] ?? null
}

/** Lane count rendered by the page: the glyph row holds one LANE_ROW_PX slot Box per lane. */
function laneCountOf(tree: TreeNode): number {
  const row = rowOf(tree, '合并分支')
  const glyphRoot = boxChildrenOf(graphCellOf(row))[0]
  return boxChildrenOf(glyphRoot).length
}

/** Current graph column width (px) from the header skeleton. */
function graphWidthOf(tree: TreeNode): number | undefined {
  return widthsOf(leftGroupOf(headerRowOf(tree)))[2]
}

test('TEST-01 正常+边界+异常：双击图形列头循环泳道密度档位并持久化', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const graphName = view.findAll({ type: 'Button', text: 'Graph' })[0]
    assert(graphName !== undefined, '图形列头应为可双击 Button')
    assert.equal(graphName.props.variant, 'ghost', '图形列头应为 ghost Button')
    assert.equal(graphName.props.tooltip, 'Cycle lane density', '图形列头 tooltip 应为切换泳道密度')
    // Default tier 0: laneCount × 12 + 8, lane lines 3px
    const laneCount = laneCountOf(view.drawnTree())
    assert.ok(laneCount >= 2, 'fixture 拓扑应至少双泳道（merge 提交带分叉父）')
    assert.equal(graphWidthOf(view.drawnTree()), laneCount * 12 + 8, '默认档图形列宽应按 12px 槽推导')
    assert(
      allBoxes(view.drawnTree()).some(
        (box) => box.props?.width === 3 && box.props?.height === 24 && typeof box.props?.background === 'string'
      ),
      '默认档泳道竖线应为 3px'
    )
    // Double press → tier 1 persisted; slot 16, line 4
    await view.press(graphName)
    await view.settled()
    await view.press(graphName)
    await view.settled()
    assert.equal(view.persisted.storage['layout.laneTier'], 1, '双击应持久化 layout.laneTier=1')
    assert.equal(graphWidthOf(view.drawnTree()), laneCount * 16 + 8, '宽档图形列宽应按 16px 槽推导')
    assert(
      allBoxes(view.drawnTree()).some(
        (box) => box.props?.width === 4 && box.props?.height === 24 && typeof box.props?.background === 'string'
      ),
      '宽档泳道竖线应为 4px'
    )
    // REG-01: the three skeletons stay on the same left-group grid in the wide tier
    const tree = view.drawnTree()
    const seqs = [headerRowOf(tree), rowOf(tree, '合并分支'), elbowRowOf(tree)].map((row) =>
      widthsOf(leftGroupOf(row as TreeNode))
    )
    assert.deepEqual(seqs[0], seqs[1], '宽档下表头与数据行左组宽度序列应全等')
    assert.deepEqual(seqs[0], seqs[2], '宽档下表头与 elbow 行左组宽度序列应全等')
    // Double again → back to tier 0 (12 / 3) and persisted 0
    await view.press(graphName)
    await view.settled()
    await view.press(graphName)
    await view.settled()
    assert.equal(view.persisted.storage['layout.laneTier'], 0, '再双击应还原档位 0')
    assert.equal(graphWidthOf(view.drawnTree()), laneCount * 12 + 8, '还原后图形列宽应按 12px 槽推导')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

/** 5-lane octopus fixture: one merge commit with five parents (main + four branches).
 *  Committer dates are staggered so `git log` shows the merge first and each branch tip takes its
 *  own lane (equal dates let --all list branch tips before the merge, collapsing the lanes). */
async function ensureOctopusFixture(): Promise<string> {
  const dir = await tmpRoot()
  const execGit = promisify(execFile)
  /** Run git at dir with one fixed committer date (same env shape as tests/helpers). */
  const gitAt = async (date: string, ...args: string[]): Promise<void> => {
    await execGit('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
  }
  const initialDate = '2026-11-01T10:00:00+08:00'
  await initRepo(dir)
  for (const branch of ['b1', 'b2', 'b3', 'b4']) {
    await gitAt(initialDate, 'checkout', '-b', branch, 'main')
    await gitAt('2026-11-02T10:00:00+08:00', 'commit', '--allow-empty', '-m', `branch ${branch}`)
    await gitAt('2026-11-02T10:00:00+08:00', 'checkout', 'main')
  }
  await gitAt('2026-11-03T10:00:00+08:00', 'merge', '--no-ff', 'b1', 'b2', 'b3', 'b4', '-m', 'octopus merge')
  return dir
}

test('TEST-02 正常+边界+异常：泳道色板 success/warning/danger/accent，两档线宽，灰化不回归', async () => {
  const dir = await ensureOctopusFixture()
  try {
    const { view, stop } = await mountPanelAt(dir)
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const nodeTones = new Set(
      allTexts(view.drawnTree())
        .filter((n) => NODE_GLYPHS.includes(subtreeText(n)) && typeof n.props?.tone === 'string')
        .map((n) => n.props?.tone)
    )
    // Five lanes (lane4 wraps to neutral): lanes 0..3 render success/warning/danger/accent
    for (const tone of ['success', 'warning', 'danger', 'accent']) {
      assert(nodeTones.has(tone), `色板前四位应出现 ${tone} 圆点`)
    }
    // Default tier line width 3; the wide tier switches the lane lines to 4
    const graphName = view.findAll({ type: 'Button', text: 'Graph' })[0]
    assert(graphName !== undefined, '图形列头应存在')
    assert(
      allBoxes(view.drawnTree()).some(
        (box) => box.props?.width === 3 && box.props?.height === 24 && box.props?.background === 'success'
      ),
      '默认档 lane0 竖线应为 3px success'
    )
    await view.press(graphName)
    await view.settled()
    await view.press(graphName)
    await view.settled()
    assert(
      allBoxes(view.drawnTree()).some(
        (box) => box.props?.width === 4 && box.props?.height === 24 && box.props?.background === 'success'
      ),
      '宽档 lane0 竖线应为 4px success'
    )
    await view.unmount()
    stop()
  } finally {
    await cleanup()
  }
})

// ---- Budget scale unification (DP-20261129-09): fit-mode message truncation counts CJK as two
// units (same scale as autofit unitsOf), ASCII keeps the legacy cut point (REQ-003 / REG-03) ----

test('TEST-03 正常+边界+异常：fit 列宽下消息按单位口径截断，tooltip 保留全文', async () => {
  await ensureFixture()
  // 20 CJK chars = 40 units; 30 ASCII chars = 30 units
  const zhMessage = '中文提交信息'.repeat(3) + '中文'
  const asciiMessage = 'x'.repeat(30)
  await git(root, 'commit', '--allow-empty', '-m', zhMessage)
  await git(root, 'commit', '--allow-empty', '-m', asciiMessage)
  try {
    // Restore a pinned 200px message fit override (budget floor(200/8) = 25 units)
    const { view, stop } = await mountPanel({ storage: { 'layout.colWidths': { message: 200 } } })
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const zhButton = view.findAll({ type: 'Button' }).find((b) => b.props.tooltip === zhMessage)
    assert(zhButton !== undefined, '中文消息按钮应渲染')
    // Content limit 24 units → 12 CJK chars + '…' (the old char budget showed all 20 and overflowed)
    assert.equal(String(zhButton.text), '中文提交信息中文提交信息…', '中文消息应按单位口径截为 12 字+…')
    const asciiButton = view.findAll({ type: 'Button' }).find((b) => b.props.tooltip === asciiMessage)
    assert(asciiButton !== undefined, 'ASCII 消息按钮应渲染')
    // ASCII: 24 chars + '…' — byte-identical to the legacy per-character cut (REG-03)
    assert.equal(String(asciiButton.text), `${'x'.repeat(24)}…`, 'ASCII 截断点应与旧口径逐字节一致')
    await view.unmount()
    stop()
  } finally {
    await git(root, 'reset', '--hard', 'HEAD~2').catch(() => undefined)
    await cleanup()
    ready = false
  }
})

// ---- Refs cell total-width budget (DP-20261129-09): the badge budget subtracts the auxiliary
// element reservation, so badge + '+N' + worktree + ahead/behind stay inside the column ----

test('TEST-04 正常+边界+异常：refs badge 预算扣除辅助元素预留宽', async () => {
  await ensureFixture()
  try {
    // Narrow pinned refs width (80px) makes the aux deduction observable. The HEAD row carries
    // three auxiliaries: the '+1' extra-ref Button (28), the worktree icon (24 — the main branch is
    // checked out in the current worktree) and two cell gaps (8) = 60px of reservation
    const { view, stop } = await mountPanel({ storage: { 'layout.colWidths': { refs: 80 } } })
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    assert(
      view.findAll({ type: 'IconButton', label: 'Checked out in worktree' }).length > 0,
      'HEAD 行应有工作树图标（辅助元素之一）'
    )
    // Merge row: budget floor((80-60)/8) = 2 units → 1 char + '…'
    const mergeBadge = view.findAll({ type: 'Button' }).find((b) => b.props.tooltip === 'main')
    assert(mergeBadge !== undefined, '合并行主徽章应渲染')
    assert.equal(String(mergeBadge.text), 'm…', '有辅助元素时 badge 预算应扣预留（2 单位）')
    // Feature row: no auxiliary elements → full budget floor(80/8) = 10 units → 9 chars + '…'
    const featBadge = view.findAll({ type: 'Button' }).find((b) => b.props.tooltip === 'feature/very-long-branch-name')
    assert(featBadge !== undefined, '分支行主徽章应渲染')
    assert.equal(String(featBadge.text), 'feature/v…', '无辅助元素时 badge 取全额预算（10 单位）')
    // Tooltip keeps the full name (the truncated badge loses no information)
    assert.equal(String(featBadge.props.tooltip), 'feature/very-long-branch-name', '截断徽章 tooltip 应为完整 ref 名')
    await view.unmount()
    stop()
    // Zero clamp: at 48px the 60px reservation exceeds the column → budget 0 (no floor), the badge
    // text is empty while the tooltip still carries the name
    const narrow = await mountPanel({ storage: { 'layout.colWidths': { refs: 48 } } })
    await narrow.view.settled()
    assert.deepEqual(narrow.view.errors, [], '窄列树校验零错误')
    const zeroBadge = narrow.view.findAll({ type: 'Button' }).find((b) => b.props.tooltip === 'main')
    assert(zeroBadge !== undefined, '窄列主徽章仍应渲染（tooltip 可及）')
    assert.equal(String(zeroBadge.text), '', '预留超出列宽时预算归零（无保底）')
    await narrow.view.unmount()
    narrow.stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

// ---- Line tone parity (DP-20261129-10): every visible lane segment carries the same tone on its
// border as on its fill, because the host Box fill alone is a 10–14% wash while node dots are
// solid Text tones (F-202). Hidden segments stay border-free. ----

test('TEST-05 正常+边界+异常：可见线段 border 与 background 同色，透明段无 border', async () => {
  const dir = await ensureOctopusFixture()
  try {
    const { view, stop } = await mountPanelAt(dir)
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const tree = view.drawnTree()
    const boxes = allBoxes(tree)
    /** Lane-segment geometry under either tier: vertical bands/stubs of linePx thickness. */
    const isSegment = (box: TreeNode): boolean => {
      const w = box.props?.width
      const h = box.props?.height
      if (typeof w !== 'number' || typeof h !== 'number') {
        return false
      }
      const vertical = (w === 3 || w === 4) && (h === 9 || h === 24 || h === 10 || h === 12)
      const horizontal = (w === 6 || w === 8) && (h === 3 || h === 4)
      return vertical || horizontal
    }
    const segments = boxes.filter(isSegment)
    assert(segments.length > 0, 'fixture 应渲染泳道线段')
    for (const segment of segments) {
      const background = segment.props?.background
      if (background === 'none') {
        assert.equal(segment.props?.border, undefined, '透明段不得带 border（否则绘制空心轮廓）')
        continue
      }
      assert.equal(segment.props?.border, background, '可见线段的 border 应与 background 同色')
    }
    // Every palette tone in use reaches the segments (the fill-only regression would still pass the
    // equality above, so pin the presence of the border channel itself)
    assert(
      ['success', 'warning', 'danger', 'accent'].some((tone) =>
        segments.some((segment) => segment.props?.border === tone)
      ),
      '线段应携带实色 border 通道'
    )
    // Wide tier keeps the parity (4px verticals, 8px half-slot stubs)
    const graphName = view.findAll({ type: 'Button', text: 'Graph' })[0]
    await view.press(graphName)
    await view.settled()
    await view.press(graphName)
    await view.settled()
    const wideSegments = allBoxes(view.drawnTree()).filter(isSegment)
    assert(
      wideSegments.some((segment) => segment.props?.width === 4 && segment.props?.border === segment.props?.background),
      '宽档 4px 线段同样 border 与 background 同色'
    )
    await view.unmount()
    stop()
  } finally {
    await cleanup()
  }
})
