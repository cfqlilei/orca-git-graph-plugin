// TC-009 上区交互与中文文案（含用例 2 空态/非法正则、用例 3 错误态重试）。
// `orca plugin test .` 在 Node 中以 Orca 同款运行时与真实树校验器挂载面板；plugin.request
// 路由到真实 worker 模块 + 真实临时 git 仓夹具——树非法（超 5000 节点 / 512KB / 非法组件）会进 view.errors。
// 本文件由 orca plugin test 转译执行，不参与 tsc -p .（tsconfig 已排除 *.test.tsx）。
import { assert, mount, mockHost, test } from 'orca/testing'
import * as panel from './panel'
import { cleanup, git, initRepo, tmpRoot } from '../tests/helpers.mjs'
import { createWorkerRouter } from '../tests/panel-support.mjs'
import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

/** 夹具根目录（懒建一次，finally 统一清理）。 */
let root = ''
let ready = false

/** 幂等建夹具：main 两提交 + feat 分支一提交 + no-ff 合并 + 工作区脏文件。 */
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

/** 挂载面板：readContext 指向夹具工作区，请求路由真实 worker（可注入失败钩子与指定工作树根/语言）。 */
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
  // 类型面 routeRequests 缺声明，运行时存在（Orca 1.4.281）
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

/** 等待搜索防抖（300ms）窗口过去。 */
async function waitForDebounce(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 450))
}

test('TC-009-1 上区主路径：载图/字形/WIP/切分支高亮/行选中/推送重拉', async () => {
  await ensureFixture()
  // 工作区脏文件（WIP 虚拟行数据源）
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    // -- 载图主路径 --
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
    // -- WIP 虚拟行 --
    assert(texts.some((value) => value.includes('Working changes')), 'WIP virtual row should render on top')
    assert(texts.some((value) => value === '○'), 'WIP 虚线节点应渲染')
    // -- 切分支定位高亮 --
    const selects = view.findAll({ type: 'Select' })
    assert.equal(selects.length, 3, '工具栏应有仓库/分支/列宽三个下拉')
    await view.select(selects[1], 'feat')
    await view.settled()
    assert.deepEqual(view.errors, [])
    const textsAfterSwitch = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(textsAfterSwitch.some((value) => value.includes('分支提交')), '分支 tip 提交应在锚定页首行')
    // 定位高亮：drawnTree 中存在 background=warning 的 Box 子树含分支 tip 短码
    //（findAll 只返回最内层元素，行容器带 Box 子节点查不到，须走树遍历）
    const tipShort = view.findAll({ type: 'Button' }).filter((b) => /^[0-9a-f]{7}$/.test(String(b.text)))[0]?.text
    assert(typeof tipShort === 'string', '分支 tip SHA 短码应存在')
    assert(
      boxWithBackgroundContains(view.drawnTree(), 'warning', String(tipShort)),
      '定位高亮行应存在（warning 背景）'
    )
    // -- 行选中（点 SHA 短码，E-07 交互载体）--
    const shaButtons = view
      .findAll({ type: 'Button' })
      .filter((button) => typeof button.text === 'string' && /^[0-9a-f]{7}$/.test(button.text))
    assert(shaButtons.length > 0, 'SHA 短码按压载体应存在')
    await view.press(shaButtons[0])
    await view.settled()
    assert.deepEqual(view.errors, [])
    // 选中态：accent 背景行 + 完整 SHA 展示（Callout）
    assert(
      boxWithBackgroundContains(view.drawnTree(), 'accent', String(tipShort)),
      '选中行应有 accent 背景'
    )
    const calloutTexts = view.findAll({ type: 'Callout' }).map((element) => element.text)
    assert(
      calloutTexts.some((value) => typeof value === 'string' && value.includes(String(tipShort))),
      '选中后应展示完整 SHA'
    )
    // -- graph.changed 推送重拉 --
    await view.post('graph.changed', { repoKey: root, revision: 'r2' })
    await view.settled()
    assert.deepEqual(view.errors, [])
    const textsAfterPush = view.findAll({ type: 'Text' }).map((element) => element.text)
    assert(textsAfterPush.some((value) => value.includes('分支提交')), '推送后提交图仍在渲染')
    await view.unmount()
    stop()
  } finally {
    // 还原脏文件并清理临时目录
    if (ready) {
      await git(root, 'checkout', '--', 'a.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

test('TC-009-2 边界：空仓空态 / 搜索无结果空态 / 正则非法红框且不发请求', async () => {
  try {
    // -- 空仓：仅 git init，无提交 --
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

    // -- 搜索无结果：worker --grep 无命中 → 专用空态 --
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

    // -- 正则非法：红框提示且不发请求（基线取开关重跑之后，追加 '[' 使正则非法）--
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

/** 树节点（drawnTree 结构的最小类型面）。 */
interface TreeNode {
  type?: string
  props?: Record<string, unknown>
  children?: Array<TreeNode | string>
}

/** 子树内全部文本拼接。 */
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

/** 是否存在 background=指定值的 Box，且其子树文本含 needle（行容器带子 Box，findAll 查不到）。 */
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
