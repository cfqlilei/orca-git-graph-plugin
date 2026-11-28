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

/** Mount the panel: readContext points at the fixture workspace, requests route to the real worker (failure hooks and a custom workspace root / locale are injectable). */
async function mountPanel(options?: {
  workspaceRoot?: string
  locale?: string
  beforeRequest?: (name: string, input: unknown) => unknown
}) {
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
  const router = createWorkerRouter(options?.workspaceRoot ?? root)
  const stop = bridge.routeRequests(async (name, input) => {
    const injected = options?.beforeRequest?.(name, input)
    if (injected instanceof Error) {
      throw injected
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
    const texts = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(texts.some((value) => value.includes('合并分支')), '合并提交信息应渲染')
    assert(texts.some((value) => value.includes('分支提交')), '分支提交信息应渲染')
    assert(texts.some((value) => value.includes('初始提交')), '初始提交信息应渲染')
    assert(texts.some((value) => value === '●'), '节点圆点应渲染')
    assert(
      texts.some((value) => ['╮', '╯', '├', '┤', '┬', '┴', '┼', '─', '│'].includes(value)),
      'lane 连线字符应渲染'
    )
    // -- WIP virtual row --
    assert(texts.some((value) => value.includes('Working changes')), 'WIP virtual row should render on top')
    assert(texts.some((value) => value === '○'), 'WIP 虚线节点应渲染')
    // -- branch switch locate-and-highlight --
    const selects = view.findAll({ type: 'Select' })
    assert.equal(selects.length, 3, '工具栏应有仓库/分支/列宽三个下拉')
    await view.select(selects[1], 'feat')
    await view.settled()
    assert.deepEqual(view.errors, [])
    const textsAfterSwitch = view.findAll({ type: 'Text' }).map((element) => element.text)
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
    // -- graph.changed push re-fetch --
    await view.post('graph.changed', { repoKey: root, revision: 'r2' })
    await view.settled()
    assert.deepEqual(view.errors, [])
    const textsAfterPush = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(textsAfterPush.some((value) => value.includes('分支提交')), '推送后提交图仍在渲染')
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
      view.findAll({ type: 'Callout' }).some((element) => element.text.includes('Load failed')),
      'worker error should show the error state'
    )
    failGraphOnce = false
    const retryButton = view.findAll({ type: 'Button', text: 'Retry' })[0]
    assert(retryButton !== undefined, 'retry button should exist')
    await view.press(retryButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    const texts = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(texts.some((value) => value.includes('合并分支')), '重试后提交图应渲染')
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
    assert(zhTexts.includes('提交信息'), 'zh mount shows the Chinese message column header')
    assert(
      zhTexts.some((value) => value.startsWith('工作树根：')),
      'zh mount shows the Chinese workspace-root footer'
    )
    assert(!zhTexts.includes('Message'), 'zh mount must not mix the English column header in')
    assert(zhTexts.some((value) => value.includes('个文件变更')), 'zh mount shows the Chinese stat line')
    assert(zhTexts.some((value) => value.includes('合并分支')), 'fixture commit messages still render')
    await zh.view.unmount()
    zh.stop()

    // -- default mount (no locale): English chrome, no Chinese chrome --
    const en = await mountPanel()
    await en.view.settled()
    assert.deepEqual(en.view.errors, [], 'en tree validates')
    const enTexts = en.view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(enTexts.includes('Message'), 'default mount shows the English column header')
    assert(
      enTexts.some((value) => value.startsWith('Workspace root: ')),
      'default mount shows the English workspace-root footer'
    )
    assert(!enTexts.includes('提交信息'), 'default mount must not mix the Chinese column header in')
    assert(enTexts.some((value) => value.includes('files changed')), 'default mount shows the English stat line')
    await en.view.unmount()
    en.stop()

    // -- fr falls back to EN --
    const fr = await mountPanel({ locale: 'fr' })
    await fr.view.settled()
    const frTexts = fr.view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(frTexts.includes('Message'), 'fr mount falls back to the EN header')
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
      zhErr.view.findAll({ type: 'Callout' }).some((element) => element.text.includes('加载失败')),
      'zh error state uses the Chinese title'
    )
    await zhErr.view.unmount()
    zhErr.stop()
    const enErr = await mountPanel({
      beforeRequest: (name) => (name === 'graph.load' ? new Error('boom') : undefined)
    })
    await enErr.view.settled()
    assert(
      enErr.view.findAll({ type: 'Callout' }).some((element) => element.text.includes('Load failed')),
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
