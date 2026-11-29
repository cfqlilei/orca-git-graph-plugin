// TC-009 upper-region interaction and copy (incl. case 2 empty states / invalid regex, case 3 error retry).
// `orca plugin test .` mounts the panel in Node with Orca's own runtime and real tree validator;
// plugin.request routes to the real worker modules + a real temp git repo fixture — an invalid tree
// (over 5000 nodes / 512KB / invalid components) lands in view.errors.
// This file is transpiled by orca plugin test and excluded from tsc -p . (tsconfig excludes *.test.tsx).
import { assert, mount, mockHost, test } from 'orca/testing'
import * as panel from './panel'
import { cleanup, git, initRepo, tmpRoot } from '../tests/helpers.mjs'
import { createWorkerRouter } from '../tests/panel-support.mjs'
import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

/** Fixture root (built lazily once; cleaned up in finally). */
let root = ''
let ready = false

/** Idempotent fixture: two commits on main + one feat commit + no-ff merge + dirty worktree file. */
async function ensureFixture(): Promise<void> {
  if (ready) {
    return
  }
  root = await tmpRoot()
  await initRepo(root)
  await git(root, 'commit', '--allow-empty', '-m', '主线提交二')
  await git(root, 'checkout', '-b', 'feat')
  await git(root, 'commit', '--allow-empty', '-m', '分支提交')
  await git(root, 'checkout', 'main')
  await git(root, 'merge', '--no-ff', 'feat', '-m', '合并分支')
  ready = true
}

/** Mount the panel: readContext points at the fixture workspace, requests route to the real worker over the host git fixture. */
async function mountPanel(options?: {
  workspaceRoot?: string
  locale?: string
  beforeRequest?: (name: string, input: unknown) => unknown
  readContext?: Record<string, unknown> | null
  respond?: (name: string) => unknown
}) {
  const host = mockHost({
    results: {
      'workspace.readContext': Object.hasOwn(options ?? {}, 'readContext')
        ? options?.readContext
        : {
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
  const router = createWorkerRouter(options?.workspaceRoot ?? root)
  const stop = bridge.routeRequests(async (name, input) => {
    const injected = options?.beforeRequest?.(name, input)
    if (injected instanceof Error) {
      throw injected
    }
    const answered = options?.respond?.(name)
    if (answered !== undefined) {
      return answered
    }
    return router.handler(name, input)
  })
  const view = await mount(panel, { host, locale: options?.locale })
  return { view, stop, router }
}

/** Wait out the search debounce window (300ms). */
async function waitForDebounce(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 450))
}

test('TC-009-1 上区主路径：载图/字形/WIP/切分支高亮/行选中/推送重拉', async () => {
  await ensureFixture()
  // Dirty worktree file (data source of the WIP virtual row)
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    // -- graph load main path --
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    // Commit messages render as pressable Buttons since DP-07 REQ-005 — collect both carriers
    const texts = [
      ...view.findAll({ type: 'Text' }).map((element) => element.text),
      ...view.findAll({ type: 'Button' }).map((element) => String(element.text))
    ]
    assert(texts.some((value) => value.includes('合并分支')), '合并提交信息应渲染')
    assert(texts.some((value) => value.includes('分支提交')), '分支提交信息应渲染')
    assert(texts.some((value) => value.includes('初始提交')), '初始提交信息应渲染')
    // Node dots are Text glyphs since DP-08 D-203 (option A): solid theme-adaptive tone
    assert(
      view.findAll({ type: 'Text' }).some((element) => ['●', '◎'].includes(element.text)),
      '节点圆点应渲染为 ●/◎ 字形 Text（实色 tone）'
    )
    // REQ-008 (table redesign D-002) + DP-20261129-09 tiers: lane lines render as solid Box
    // segments at the default tier (verticals 3×24 through rows, elbow 3×10/3×11 bands + 6×3
    // half-slot horizontal stubs), no box-drawing Text glyphs
    assert(
      view.findAll({ type: 'Box' }).some((element) => element.props.width === 3 && element.props.height === 24),
      'lane 竖线应渲染为 3×24 实线 Box'
    )
    assert(
      view.findAll({ type: 'Box' }).some((element) => element.props.width === 6 && element.props.height === 3),
      'elbow 横段应渲染为 6×3 半槽 Box'
    )
    assert(
      view.findAll({ type: 'Box' }).some((element) => element.props.width === 3 && element.props.height === 10),
      'elbow 上半高竖段应渲染为 3×10 Box'
    )
    assert(
      view.findAll({ type: 'Box' }).some((element) => element.props.width === 3 && element.props.height === 11),
      'elbow 下半高竖段应渲染为 3×11 Box（10 + 3 + 11 = 24）'
    )
    assert(
      !texts.some((value) => ['╮', '╯', '├', '┤', '┬', '┴', '┼', '─', '│'].includes(value)),
      '连线不应再用字形字符渲染'
    )
    // -- WIP virtual row --
    assert(texts.some((value) => value.includes('Working changes')), 'WIP virtual row should render on top')
    // WIP hollow node: ○ Text glyph with warning tone since DP-08 D-203 (option A)
    assert(
      view.findAll({ type: 'Text' }).some((element) => element.text === '○' && element.props.tone === 'warning'),
      'WIP 虚线节点应渲染为 ○ warning 字形'
    )
    // -- branch switch locate-and-highlight --
    const selects = view.findAll({ type: 'Select' })
    assert.equal(selects.length, 3, '工具栏应有仓库/分支/列宽三个下拉')
    // The branch dropdown is the one labelled Branch (labels are hidden but still on the props)
    const branchSelect = selects.find((element) => String(element.props.label) === 'Branch')
    assert(branchSelect !== undefined, '分支下拉应存在')
    await view.select(branchSelect, 'feat')
    await view.settled()
    assert.deepEqual(view.errors, [])
    const textsAfterSwitch = [
      ...view.findAll({ type: 'Text' }).map((element) => element.text),
      ...view.findAll({ type: 'Button' }).map((element) => String(element.text))
    ]
    assert(textsAfterSwitch.some((value) => value.includes('分支提交')), '分支 tip 提交应在锚定页首行')
    // Locate highlight: some Box subtree with background=warning contains the branch tip short SHA
    // (findAll returns only innermost elements; row containers carry Box children, so walk the tree)
    const tipShort = view.findAll({ type: 'Button' }).filter((b) => /^[0-9a-f]{7}$/.test(String(b.text)))[0]?.text
    assert(typeof tipShort === 'string', '分支 tip SHA 短码应存在')
    assert(
      boxWithBackgroundContains(view.drawnTree(), 'warning', String(tipShort)),
      '定位高亮行应存在（warning 背景）'
    )
    // -- row selection (pressing the SHA short code, E-07 interaction vehicle) --
    const shaButtons = view
      .findAll({ type: 'Button' })
      .filter((button) => typeof button.text === 'string' && /^[0-9a-f]{7}$/.test(button.text))
    assert(shaButtons.length > 0, 'SHA 短码按压载体应存在')
    await view.press(shaButtons[0])
    await view.settled()
    assert.deepEqual(view.errors, [])
    // Selected state: accent-background row + full SHA shown in a Callout
    assert(
      boxWithBackgroundContains(view.drawnTree(), 'accent', String(tipShort)),
      '选中行应有 accent 背景'
    )
    const calloutTexts = view.findAll({ type: 'Callout' }).map((element) => element.text)
    assert(
      calloutTexts.some((value) => typeof value === 'string' && value.includes(String(tipShort))),
      '选中后应展示完整 SHA'
    )
    // -- host gitChanged event re-fetch (the host forwards git changes; the worker no longer posts) --
    await view.emit('workspace.gitChanged', { workspaceId: 'ws-test', repoId: 'r1', worktreeId: 'w1' })
    await view.settled()
    assert.deepEqual(view.errors, [])
    const textsAfterPush = [
      ...view.findAll({ type: 'Text' }).map((element) => element.text),
      ...view.findAll({ type: 'Button' }).map((element) => String(element.text))
    ]
    assert(textsAfterPush.some((value) => value.includes('分支提交')), '事件后提交图仍在渲染')
    await view.unmount()
    stop()
  } finally {
    // Restore the dirty file and clean up the temp dir
    if (ready) {
      await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

test('TC-009-2 边界：空仓空态 / 搜索无结果空态 / 正则非法红框且不发请求', async () => {
  try {
    // -- empty repo: git init only, no commits --
    const emptyRoot = await tmpRoot()
    await mkdir(emptyRoot, { recursive: true })
    await git(emptyRoot, 'init', '-b', 'main')
    const emptyMount = await mountPanel({ workspaceRoot: emptyRoot })
    await emptyMount.view.settled()
    assert.deepEqual(emptyMount.view.errors, [])
    assert(
      emptyMount.view.findAll({ type: 'EmptyState' }).some((element) => element.label === 'No commits'),
      'empty repo should show the No-commits empty state'
    )
    await emptyMount.view.unmount()
    emptyMount.stop()
    await cleanup()

    // -- no search result: worker --grep misses → dedicated empty state --
    await ensureFixture()
    const { view, stop, router } = await mountPanel()
    await view.settled()
    const searchInput = view.findAll({ type: 'Input' })[0]
    assert(searchInput !== undefined, '搜索框应存在')
    await view.type(searchInput, '完全不存在的关键字')
    await waitForDebounce()
    await view.settled()
    assert.deepEqual(view.errors, [])
    assert(
      view.findAll({ type: 'EmptyState' }).some((element) => element.label === 'No matching commits'),
      'no-search-result should show its dedicated empty state'
    )
    const lastLoad = [...router.calls].reverse().find((call) => call.name === 'graph.load')
    assert(lastLoad !== undefined, '搜索应触发 graph.load')
    const input = lastLoad.input as { search?: { text: string } }
    assert.equal(input.search?.text, '完全不存在的关键字', '搜索参数应传 worker')

    // -- invalid regex: red-frame hint and no request (baseline counted after the toggle re-run; appending '[' breaks the regex) --
    const regexButton = view.findAll({ type: 'Button', text: '.*' })[0]
    await view.press(regexButton)
    await view.settled()
    const graphLoadCount = router.calls.filter((call) => call.name === 'graph.load').length
    await view.type(searchInput, '[')
    await waitForDebounce()
    await view.settled()
    assert.deepEqual(view.errors, [])
    assert(
      view.findAll({ type: 'Callout' }).some((element) => element.text.includes('Invalid regex')),
      'invalid regex should show the hint'
    )
    assert.equal(view.findAll({ type: 'Input' })[0].props.invalid, true, '搜索框应红框')
    assert.equal(
      router.calls.filter((call) => call.name === 'graph.load').length,
      graphLoadCount,
      '非法正则不应发起请求'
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

test('TC-009-3 异常：worker 报错错误态与重试', async () => {
  await ensureFixture()
  try {
    let failGraphOnce = true
    const { view, stop } = await mountPanel({
      beforeRequest: (name) => (name === 'graph.load' && failGraphOnce ? new Error('模拟 worker 失败') : undefined)
    })
    await view.settled()
    assert(
      view.findAll({ type: 'Callout' }).some((element) => element.text.includes('Read failed')),
      'worker error should show the readFailed title'
    )
    failGraphOnce = false
    const retryButton = view.findAll({ type: 'Button', text: 'Retry' })[0]
    assert(retryButton !== undefined, 'retry button should exist')
    await view.press(retryButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    const retryTexts = [
      ...view.findAll({ type: 'Text' }).map((element) => element.text),
      ...view.findAll({ type: 'Button' }).map((element) => String(element.text))
    ]
    assert(retryTexts.some((value) => value.includes('合并分支')), '重试后提交图应渲染')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

// TC-102 locale integration (REQ-102): the panel resolves its string pack from orca.env.locale
// at render time — zh* uses the ZH pack, the default and unknown locales fall back to EN, and a
// mounted tree never mixes the two packs.
test('TC-102 locale: zh-CN pack / en default / fr fallback, no mixing, error text follows locale', async () => {
  await ensureFixture()
  // Dirty file so the WIP virtual row and its stat line render.
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    // -- zh-CN: Chinese chrome, no English chrome (no mixing); fixture data stays Chinese --
    const zh = await mountPanel({ locale: 'zh-CN' })
    await zh.view.settled()
    assert.deepEqual(zh.view.errors, [], 'zh tree validates')
    const zhTexts = zh.view.findAll({ type: 'Text' }).map((element) => element.text)
    // The message column header is a pressable column-name Button since the table redesign
    assert(zh.view.findAll({ type: 'Button', text: '提交信息' }).length > 0, 'zh mount shows the Chinese message column header')
    // The footer names the loaded workspace (remote workspaces expose no local path)
    assert(
      zhTexts.includes('已加载工作区'),
      'zh mount shows the Chinese workspace-loaded footer'
    )
    assert(!zhTexts.includes('Message'), 'zh mount must not mix the English column header in')
    assert(zhTexts.some((value) => value.includes('个文件变更')), 'zh mount shows the Chinese stat line')
    // Fixture commit messages ride on message Buttons since DP-07 REQ-005
    assert(
      zh.view.findAll({ type: 'Button' }).some((element) => String(element.text).includes('合并分支')),
      'zh mount shows the fixture commit messages'
    )
    await zh.view.unmount()
    zh.stop()

    // -- default mount (no locale): English chrome, no Chinese chrome --
    const en = await mountPanel()
    await en.view.settled()
    assert.deepEqual(en.view.errors, [], 'en tree validates')
    const enTexts = en.view.findAll({ type: 'Text' }).map((element) => element.text)
    // The English message header lives on the column-name Button (table redesign D-001)
    assert(en.view.findAll({ type: 'Button', text: 'Message' }).length > 0, 'default mount shows the English column header')
    assert(enTexts.includes('Workspace loaded'), 'default mount shows the English workspace-loaded footer')
    assert(!enTexts.includes('提交信息'), 'default mount must not mix the Chinese column header in')
    assert(enTexts.some((value) => value.includes('files changed')), 'default mount shows the English stat line')
    await en.view.unmount()
    en.stop()

    // -- fr falls back to EN --
    const fr = await mountPanel({ locale: 'fr' })
    await fr.view.settled()
    const frTexts = fr.view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(fr.view.findAll({ type: 'Button', text: 'Message' }).length > 0, 'fr mount falls back to the EN header')
    assert(!frTexts.includes('提交信息'), 'fr mount must not show Chinese chrome')
    await fr.view.unmount()
    fr.stop()

    // -- error state follows locale: zh and en each assert once --
    const zhErr = await mountPanel({
      locale: 'zh-CN',
      beforeRequest: (name) => (name === 'graph.load' ? new Error('boom') : undefined)
    })
    await zhErr.view.settled()
    assert(
      zhErr.view.findAll({ type: 'Callout' }).some((element) => element.text.includes('读取失败')),
      'zh error state uses the Chinese title'
    )
    await zhErr.view.unmount()
    zhErr.stop()
    const enErr = await mountPanel({
      beforeRequest: (name) => (name === 'graph.load' ? new Error('boom') : undefined)
    })
    await enErr.view.settled()
    assert(
      enErr.view.findAll({ type: 'Callout' }).some((element) => element.text.includes('Read failed')),
      'en error state uses the English title'
    )
    await enErr.view.unmount()
    enErr.stop()
  } finally {
    if (ready) {
      await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

// ---- Revamp plan P2: TC-001 column order / TC-003 message grow + row separators (REQ-001/003/011) ----

/** Collect all Text contents inside a subtree, in child order. */
function subtreeTexts(node: TreeNode | null | undefined): string[] {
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
      out.push(...subtreeTexts(child))
    }
  }
  return out
}

/** Count subtree nodes matching pred (depth-first). */
function countNodes(node: TreeNode | null | undefined, pred: (candidate: TreeNode) => boolean): number {
  if (!node || typeof node === 'string') {
    return 0
  }
  const own = pred(node) ? 1 : 0
  const childCount = (node.children ?? []).reduce(
    (sum, child) => sum + (typeof child === 'string' ? 0 : countNodes(child, pred)),
    0
  )
  return own + childCount
}

/** First subtree node matching pred (depth-first). */
function findNode(
  node: TreeNode | null | undefined,
  pred: (candidate: TreeNode) => boolean
): TreeNode | null {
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

test('TC-001-1 正常：表头列序为 分支/标记→图形→消息→作者→时间→SHA→变更；时间带年份', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const header = findNode(view.drawnTree(), (n) => n.type === 'Box' && n.props?.height === 24 && n.props?.background === 'muted')
    assert(header !== null, '表头行应存在（height 24 muted 背景）')
    const labels = subtreeTexts(header).filter((value) => value.trim() !== '')
    assert.deepEqual(
      labels,
      ['Refs', 'Graph', 'Message', 'Author', 'Date', 'SHA', 'Changes'],
      '表头列序应为 refs→graph→message→author→datetime→sha→changes（列间为柄槽灰线，无竖线按钮）'
    )
    // REQ-002 integration echo: commit rows render yyyy/mm/dd hh:mm datetimes
    const texts = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(texts.some((value) => value === '2026/11/01 10:00'), '提交行时间应为 2026/11/01 10:00 形态')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-001-2 边界：无 refs 装饰的提交行各列仍渲染对齐', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // The initial commit carries no branch decoration (HEAD -> main points at the merge)
    const row = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 24 && subtreeText(n).includes('初始提交')
    )
    assert(row !== null, '初始提交行应存在')
    const rowText = subtreeText(row)
    assert(rowText.includes('2026/11/01 10:00'), '行内应含时间列')
    assert(rowText.includes('测试作者'), '行内应含作者列')
    // Same row carries its short SHA (7 hex) in the SHA column
    const short = rowText.match(/[0-9a-f]{7}/)
    assert(short !== null, '行内应含短 SHA 列')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-001-3 异常：空仓进入 EmptyState 不渲染表头', async () => {
  const emptyRoot = await tmpRoot()
  await mkdir(emptyRoot, { recursive: true })
  await git(emptyRoot, 'init', '-b', 'main')
  try {
    const { view, stop } = await mountPanel({ workspaceRoot: emptyRoot })
    await view.settled()
    assert(
      view.findAll({ type: 'EmptyState' }).some((element) => element.label === 'No commits'),
      '空仓应显示无提交空态'
    )
    const texts = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(!texts.includes('Message'), '空仓不应渲染表头')
    assert(!texts.includes('Refs'), '空仓不应渲染表头（refs）')
    await view.unmount()
    stop()
  } finally {
    await cleanup()
  }
})

test('TC-003-1 正常：消息列 Box grow 弹性占满；TC-003-2 message 为按压载体携带完整值 tooltip', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const growBox = findNode(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.grow === true && n.props?.minWidth === 72 && subtreeText(n).includes('合并分支')
    )
    assert(growBox !== null, '消息列应 grow 弹性占满剩余宽（minWidth 72 收缩地板）')
    // The message cell is a pressable ghost Button since DP-07 REQ-005; its tooltip carries the
    // full message (REQ-006), replacing the CSS truncate
    const messageButton = view.findAll({ type: 'Button' }).find((element) => element.text === '合并分支')
    assert(messageButton !== undefined, '合并提交消息应渲染为 Button')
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

test('TC-003-3 边界：WIP 行同样带分隔线且末行不重复；REQ-009 folder 图标渲染', async () => {
  await ensureFixture()
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // 5 rows (WIP + merge + branch + second + initial); row separators are removed entirely
    // (table redesign ruling 1A / REQ-005) — only the upper/lower region divider stays
    const separators = countNodes(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 1 && n.props?.direction === 'row'
    )
    assert.equal(separators, 0, '行间分隔线应删除（0 条骨架）')
    // Worktree icon: the checked-out branch row carries a folder IconButton (REQ-009 / 3A)
    const folderIcons = view.findAll({ type: 'IconButton' }).filter((element) => element.props.icon === 'folder')
    assert(folderIcons.length > 0, '检出分支行应渲染 folder 工作树图标')
    assert(
      String(folderIcons[0].props.tooltip ?? '').length > 0,
      'folder 图标 tooltip 应携带工作树路径'
    )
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

// ---- Revamp plan P4: TC-006 upper-region shell (collapse + height tiers) / TC-005 column fit ----

test('TC-006-1 正常：标题行「提交历史 · 仓库名」渲染且点击折叠隐藏表格', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [])
    const texts = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(texts.some((value) => value.startsWith('Commit history · ggp-')), '上区标题行应为 Commit history · 仓库名')
    const collapseButton = view.findAll({ type: 'IconButton', label: 'Collapse commit history' })[0]
    assert(collapseButton !== undefined, '上区折叠按钮应存在')
    await view.press(collapseButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    const collapsedTexts = [
      ...view.findAll({ type: 'Text' }).map((element) => element.text),
      ...view.findAll({ type: 'Button' }).map((element) => String(element.text))
    ]
    assert(!collapsedTexts.includes('Message'), '折叠后表格（表头）应隐藏')
    assert(!collapsedTexts.some((value) => value.includes('合并分支')), '折叠后提交行应隐藏')
    assert.equal(view.persisted.storage['layout.upperCollapsed'], true, '折叠应写入 storage')
    const expandButton = view.findAll({ type: 'IconButton', label: 'Expand commit history' })[0]
    await view.press(expandButton)
    await view.settled()
    const reopened = [
      ...view.findAll({ type: 'Text' }).map((element) => element.text),
      ...view.findAll({ type: 'Button' }).map((element) => String(element.text))
    ]
    assert(reopened.some((value) => value.includes('合并分支')), '展开后提交行应恢复')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-008-1 正常：上下区 3:1 固定比例 + 1px 分隔条 + 根为 grow Box', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    // Panel root is a grow Box, not a Stack
    assert.equal(view.findAll({ type: 'Stack' }).length, 0, '面板根不应为 Stack')
    // A-001: every flex column on the height chain zeroes its content minimum (root, main area,
    // both regions) — any survivor would grow the panel past the viewport under tall content
    const minHeightZeroBoxes = countNodes(view.drawnTree(), (n) => n.type === 'Box' && n.props?.minHeight === 0)
    assert.equal(minHeightZeroBoxes, 4, '高度链上应有 4 个 minHeight 0 的 Box（根/主区/上区/下区）')
    // Upper region: height 75% + minHeight 0 (A-001: the flex content minimum would otherwise
    // push the share past 75% when the table is taller) containing the commit-history title
    const upper = findNode(
      view.drawnTree(),
      (n) =>
        n.type === 'Box' &&
        n.props?.height === '75%' &&
        n.props?.minHeight === 0 &&
        subtreeText(n).includes('Commit history')
    )
    assert(upper !== null, '上区容器应为 75% 高度且 minHeight 0（内容超出份额时不撑破比例）')
    // Lower region: height 25% + minHeight 0 containing the changes title
    const lower = findNode(
      view.drawnTree(),
      (n) =>
        n.type === 'Box' &&
        n.props?.height === '25%' &&
        n.props?.minHeight === 0 &&
        subtreeText(n).includes('Changes')
    )
    assert(lower !== null, '下区容器应为 25% 高度且 minHeight 0（内容超出份额时不撑破比例）')
    // Divider: a standalone 1px muted shrink-locked Box between the regions
    const divider = countNodes(
      view.drawnTree(),
      (n) => n.type === 'Box' && n.props?.height === 1 && n.props?.background === 'muted' && n.props?.shrink === false
    )
    assert.equal(divider, 1, '上下区之间应有 1 条 1px muted 分隔条')
    // Single scroll container each: the upper and lower content scroll vertically
    assert(
      countNodes(view.drawnTree(), (n) => n.type === 'Box' && n.props?.scroll === 'y') >= 2,
      '上下区内容应各有一个垂直滚动容器'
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

test('TC-008-2 边界：折叠一区时另一区容器仍渲染', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // Collapse the upper region → the lower 25% container still renders
    const collapseButton = view.findAll({ type: 'IconButton', label: 'Collapse commit history' })[0]
    await view.press(collapseButton)
    await view.settled()
    assert.deepEqual(view.errors, [], '折叠上区后树校验零错误')
    assert(
      findNode(view.drawnTree(), (n) => n.type === 'Box' && n.props?.height === '25%') !== null,
      '折叠上区后下区容器仍渲染'
    )
    assert(
      findNode(view.drawnTree(), (n) => n.type === 'Box' && n.props?.height === '75%') === null,
      '折叠上区后不再渲染 75% 容器'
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

test('TC-008-3 异常：高度档循环与 upperHeight 残留全部清除', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // The height-tier cycle button is gone
    assert(
      view.findAll({ type: 'Button' }).every((button) => !String(button.text).startsWith('Height')),
      '不应再渲染高度档按钮'
    )
    // Interacting with the panel writes no upperHeight key
    const collapseButton = view.findAll({ type: 'IconButton', label: 'Collapse commit history' })[0]
    await view.press(collapseButton)
    await view.settled()
    assert.equal(view.persisted.storage['layout.upperHeight'], undefined, '不应写入 layout.upperHeight')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-007-1 正常：上/下区标题为 xs 档', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    const upperTitle = view.findAll({ type: 'Text' }).find((element) => String(element.text).startsWith('Commit history · '))
    assert(upperTitle !== undefined, '上区标题应渲染')
    assert.equal(upperTitle.props.size, 'xs', '上区标题应为 xs 档')
    const lowerTitle = view.findAll({ type: 'Text' }).find((element) => element.text === 'Changes')
    assert(lowerTitle !== undefined, '下区标题应渲染')
    assert.equal(lowerTitle.props.size, 'xs', '下区标题应为 xs 档')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-006-3 异常：无选中仓时标题行显示占位且折叠不崩溃', async () => {
  const emptyRoot = await tmpRoot()
  await mkdir(emptyRoot, { recursive: true })
  try {
    const { view, stop } = await mountPanel({ workspaceRoot: emptyRoot })
    await view.settled()
    assert.deepEqual(view.errors, [], '无仓挂载树校验零错误')
    const texts = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(texts.some((value) => value.startsWith('Commit history · ')), '无仓时标题行应显示占位')
    const collapseButton = view.findAll({ type: 'IconButton', label: 'Collapse commit history' })[0]
    assert(collapseButton !== undefined, '无仓时折叠按钮应存在')
    await view.press(collapseButton)
    await view.settled()
    assert.deepEqual(view.errors, [], '无仓折叠后树校验零错误（不崩溃）')
    await view.unmount()
    stop()
  } finally {
    await cleanup()
  }
})

test('TC-005 集成：双击竖线分隔条左列自适应并持久化，再双击还原', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // The fit target moved onto the header column-name button (table redesign D-001)
    const authorName = view.findAll({ type: 'Button', text: 'Author' })[0]
    assert(authorName !== undefined, 'author 表头列名按钮应存在')
    // Author column name: first press records, second press pairs into a double → override written
    await view.press(authorName)
    await view.settled()
    await view.press(authorName)
    await view.settled()
    const override = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert(override !== undefined, 'colWidths 覆盖应写入 storage')
    assert(typeof override?.author === 'number', 'author 列覆盖宽度应为数字')
    // Double again → restored to the preset default (override entry removed)
    await view.press(authorName)
    await view.settled()
    await view.press(authorName)
    await view.settled()
    const restored = view.persisted.storage['layout.colWidths'] as Record<string, number> | undefined
    assert(restored?.author === undefined, '再双击应还原默认（覆盖移除）')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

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
  const own = typeof node === 'string' ? node : ''
  if (typeof node === 'string') {
    return own
  }
  const childText = (node.children ?? []).map((child) => (typeof child === 'string' ? child : subtreeText(child))).join('')
  return childText
}

/** Whether a Box with the given background exists whose subtree text contains needle (row containers carry child Boxes, invisible to findAll). */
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

// ---- P5 error-state tiers (TC-006) and the capability probe (TC-007) ----

test('TC-006-2 边界：readContext 为 null → 无聚焦工作区 + 重试，不发 git 读请求', async () => {
  await ensureFixture()
  try {
    const { view, stop, router } = await mountPanel({ readContext: null })
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    assert(
      view.findAll({ type: 'Callout' }).some((element) => element.text.includes('No focused workspace')),
      '无聚焦态应显示 noContext 文案'
    )
    assert(view.findAll({ type: 'Button', text: 'Retry' }).length > 0, '无聚焦态保留重试按钮')
    assert.deepEqual(router.calls.filter((call) => call.name === 'repos.scan'), [], '无聚焦态不应发仓库扫描')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-007-2 边界：宿主能力不足 → 升级提示，无重试且不发 git 请求', async () => {
  await ensureFixture()
  try {
    const { view, stop, router } = await mountPanel({ respond: (name) => (name === 'ping' ? { ok: false } : undefined) })
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    assert(
      view.findAll({ type: 'Callout' }).some((element) => element.text.includes('This Orca version cannot read remote workspaces')),
      '旧宿主应显示能力不足文案'
    )
    assert(view.findAll({ type: 'Button', text: 'Retry' }).length === 0, '能力不足态不显示重试')
    assert.deepEqual(router.calls.filter((call) => call.name === 'repos.scan'), [], '能力不足态不发 git 请求')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})

test('TC-006-3 异常：宿主 unavailable → 主机不可用 + 重试', async () => {
  await ensureFixture()
  try {
    let failOnce = true
    const unavailable = Object.assign(new Error('this workspace lives on an SSH host'), { code: 'unavailable' })
    const { view, stop } = await mountPanel({
      beforeRequest: (name) => (name === 'repos.scan' && failOnce ? unavailable : undefined)
    })
    await view.settled()
    assert(
      view.findAll({ type: 'Callout' }).some((element) => element.text.includes('Workspace host unavailable')),
      '主机不可用态应显示对应文案'
    )
    assert(view.findAll({ type: 'Button', text: 'Retry' }).length > 0, '主机不可用态保留重试')
    failOnce = false
    await view.press(view.findAll({ type: 'Button', text: 'Retry' })[0])
    await view.settled()
    assert.deepEqual(view.errors, [])
    assert(
      view.findAll({ type: 'Text' }).some((element) => String(element.text).includes('files changed')),
      '重试后数据面恢复'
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

test('TC-006-1 正常：其余失败 → 读取失败 + 重试；zh 文案随 locale', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel({
      locale: 'zh-CN',
      beforeRequest: (name) => (name === 'repos.scan' ? new Error('boom') : undefined)
    })
    await view.settled()
    assert(
      view.findAll({ type: 'Callout' }).some((element) => element.text.includes('读取失败')),
      '读取失败态显示对应标题'
    )
    assert(view.findAll({ type: 'Button', text: '重试' }).length > 0, '读取失败态保留重试')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await cleanup()
      ready = false
    }
  }
})
