// UI layout revamp 2 — P2 GraphTable integration suite (TC-002/003/006/011): horizontal-scroll
// removal (shrinkable columns over floors, graph column pinned), the vertical-line fit handle,
// full-column truncation and the count-only changes cell.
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
    // Pair two presses on the refs handle → override pinned
    const refsHandle = view.findAll({ type: 'Button', text: '│' })[0]
    assert(refsHandle !== undefined, '竖线分隔条应存在')
    await view.press(refsHandle)
    await view.settled()
    await view.press(refsHandle)
    await view.settled()
    const override = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert(typeof override?.refs === 'number', 'refs 覆盖宽度应写入 storage')
    const pinned = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.width === override?.refs && n.props?.shrink === false && subtreeText(n) === 'Refs'
    )
    assert(pinned !== null, '覆盖激活的 refs 列应 shrink 锁死定宽')
    // Restore (double again) → the pinned box disappears
    await view.press(refsHandle)
    await view.settled()
    await view.press(refsHandle)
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

test('TC-003-1 正常：列分隔符为竖线 ghost Button，tooltip 沿用自适应文案', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const bars = view.findAll({ type: 'Button', text: '│' })
    // Handles sit after refs / message / author / datetime / sha (changes is right-most, none)
    assert.equal(bars.length, 5, '应有 5 个竖线分隔条')
    assert.equal(bars[0].props.tooltip, 'Fit column', '竖线 tooltip 应为自适应列宽文案')
    assert.equal(bars[0].props.variant, 'ghost', '竖线分隔条应为 ghost Button')
    // The old icon handle is gone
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

test('TC-003-3 异常：两次按压不同列不触发自适应', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const bars = view.findAll({ type: 'Button', text: '│' })
    await view.press(bars[0])
    await view.settled()
    await view.press(bars[2])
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

test('TC-006-1 正常：全部表头 Text 与时间单元格带 truncate', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Header row: every header Text truncates (scoped to the header subtree — 'Changes' also
    // names the lower-region title)
    const header = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && n.props?.background === 'muted'
    )
    assert(header !== null, '表头行应存在')
    const headerLabels = collectTexts(header)
    assert.deepEqual(
      headerLabels.filter((value) => value !== '│'),
      ['Refs', 'Graph', 'Message', 'Author', 'Date', 'SHA', 'Changes'],
      '七个表头 Text 应齐'
    )
    const headerTextNodes = collectTextNodes(header)
    assert.equal(headerTextNodes.length, 7, '七个表头 Text 节点')
    for (const text of headerTextNodes) {
      assert.equal(text.props?.truncate, true, `表头 ${text.text} 应带 truncate`)
    }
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
    // Baseline: no neutral (dimmed) node glyphs and no warning row
    assert(
      view.findAll({ type: 'Text' }).every((element) => element.text !== '●' || element.props.tone !== 'neutral'),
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
    const neutralNodes = view.findAll({ type: 'Text' }).filter((element) => element.text === '●' && element.props.tone === 'neutral')
    assert(neutralNodes.length > 0, '非目标 lane 节点应变灰（neutral）')
    // Press the same badge again → cancel
    await view.press(mainBadge)
    await view.settled()
    assert(!boxWithBackgroundContains(view.drawnTree(), 'warning', '合并分支'), '再点同目标应取消高亮')
    assert(
      view.findAll({ type: 'Text' }).every((element) => element.text !== '●' || element.props.tone !== 'neutral'),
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
