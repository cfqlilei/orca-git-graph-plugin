// TC-009 离线主路径：载图 / lane 字形 / WIP 虚拟行 / 切分支定位高亮 / 行选中 / 推送重拉。
// `orca plugin test .` 在 Node 中以 Orca 同款运行时与真实树校验器挂载面板；plugin.request
// 路由到真实 worker 模块 + 真实临时 git 仓夹具——树非法（超 5000 节点 / 512KB / 非法组件）会进 view.errors。
// 本文件由 orca plugin test 转译执行，不参与 tsc -p .（tsconfig 已排除 *.test.tsx）。
import { assert, mount, mockHost, test } from 'orca/testing'
import * as panel from './panel'
import { cleanup, git, initRepo, tmpRoot } from '../tests/helpers.mjs'
import { scanRepos } from '../worker/repo-scan.mjs'
import { listBranches, loadGraph } from '../worker/graph-page.mjs'
import { loadWipStatus } from '../worker/change-list.mjs'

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

/** 面板全部 plugin.request 路由到真实 worker 模块（夹具仓直读）。 */
function routeRealWorker(host: { routeRequests: (h: (name: string, input: unknown) => Promise<unknown>) => () => void }, workspaceRoot: string): () => void {
  return host.routeRequests(async (name, input) => {
    const args = (input ?? {}) as Record<string, unknown>
    switch (name) {
      case 'ping':
        return { ok: true, rootPath: workspaceRoot }
      case 'repos.scan': {
        const { repos } = await scanRepos(workspaceRoot)
        return { repos, revision: repos.map((repo) => repo.head ?? '-').join(',') }
      }
      case 'branches.list':
        return await listBranches(workspaceRoot)
      case 'graph.load':
        return await loadGraph(workspaceRoot, {
          refs: typeof args.refs === 'string' ? args.refs : undefined,
          cursor: typeof args.cursor === 'number' ? args.cursor : undefined,
          limit: typeof args.limit === 'number' ? args.limit : undefined
        })
      case 'wip.status':
        return await loadWipStatus(workspaceRoot)
      default:
        throw new Error(`测试未路由的请求：${name}`)
    }
  })
}

/** 挂载面板：readContext 指向夹具工作区，请求路由真实 worker。 */
async function mountPanelWithRepo() {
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
  const bridge = host as unknown as { routeRequests: (h: (name: string, input: unknown) => Promise<unknown>) => () => void }
  const stop = routeRealWorker(bridge, root)
  const view = await mount(panel, { host })
  return { view, stop }
}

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

test('TC-009-1 上区主路径：载图/字形/WIP/切分支高亮/行选中/推送重拉', async () => {
  await ensureFixture()
  // 工作区脏文件（WIP 虚拟行数据源）
  const { appendFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  await appendFile(join(root, 'a.txt'), 'dirty\n')
  try {
    // -- 载图主路径 --
    const { view, stop } = await mountPanelWithRepo()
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
    assert(texts.some((value) => value.includes('工作区变更')), 'WIP 虚拟行应置顶显示')
    assert(texts.some((value) => value === '○'), 'WIP 虚线节点应渲染')
    // -- 切分支定位高亮 --
    const selects = view.findAll({ type: 'Select' })
    assert.equal(selects.length, 2, '工具栏应有仓库/分支两个下拉')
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
