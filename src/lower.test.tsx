// TC-011 change-region file tree and dual diff modes + TC-010 layout memory persistence (orca/testing offline suite).
// Real worker module routing + a real temp git repo fixture; an invalid tree (over the node/byte budget) lands in view.errors.
// This file is transpiled by orca plugin test and excluded from tsc -p . (tsconfig excludes *.test.tsx).
import { assert, mount, mockHost, test } from 'orca/testing'
import * as panel from './panel'
import { cleanup, git, tmpRoot } from '../tests/helpers.mjs'
import { createWorkerRouter } from '../tests/panel-support.mjs'
import { mkdir, writeFile, appendFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Fixture root (built lazily once; cleaned up in finally). */
let root = ''
let ready = false

/** Build the a.txt content: 40 lines line01~line40. */
function lines40(): string {
  return Array.from({ length: 40 }, (_, i) => `line${String(i + 1).padStart(2, '0')}`).join('\n') + '\n'
}

/** Idempotent fixture: initial 40 lines → multi-segment edits (4 hunks + a nested dir file) → rename and add → oversized file → WIP dirty files. */
async function ensureFixture(): Promise<void> {
  if (ready) {
    return
  }
  root = await tmpRoot()
  await mkdir(root, { recursive: true })
  await git(root, 'init', '-b', 'main')
  await writeFile(join(root, 'a.txt'), lines40())
  await git(root, 'add', '.')
  await git(root, 'commit', '-m', '初始提交')
  // Multi-segment edits: touch lines 02/10/20/38 (gaps >2×context 3 → 4 hunks) + add a nested dir file
  const modified = lines40()
    .split('\n')
    .map((line, index) => ([2, 10, 20, 38].includes(index + 1) ? `CHANGED-${String(index + 1).padStart(2, '0')}` : line))
    .join('\n')
  await writeFile(join(root, 'a.txt'), modified)
  await mkdir(join(root, 'src', 'deep'), { recursive: true })
  await writeFile(join(root, 'src', 'deep', 'util.txt'), '工具\n')
  await git(root, 'add', '.')
  await git(root, 'commit', '-m', '多段修改')
  // Rename and add
  await git(root, 'mv', 'a.txt', 'renamed.txt')
  await writeFile(join(root, 'b.txt'), 'B1\nB2\nB3\n')
  await git(root, 'add', '.')
  await git(root, 'commit', '-m', '重命名与新增')
  // Oversized file: one hunk of ~82KB (over the 48KB slice budget → truncated)
  await writeFile(join(root, 'big.txt'), `${Array.from({ length: 2000 }, () => 'X'.repeat(40)).join('\n')}\n`)
  await git(root, 'add', '.')
  await git(root, 'commit', '-m', '超大文件')
  // WIP: modify b.txt + untracked note.txt
  await appendFile(join(root, 'b.txt'), 'B4\n')
  await writeFile(join(root, 'note.txt'), 'note\n')
  ready = true
}

/** Commit message → full sha (looked up in the fixture). */
async function shaOf(message: string): Promise<string> {
  const out = await git(root, 'log', '--format=%H %s', '--all')
  const line = out.split('\n').find((item) => item.endsWith(` ${message}`))
  return line?.slice(0, 40) ?? ''
}

/** Mount the panel: readContext points at the fixture workspace, requests route to the real worker (failure hooks and persistence seeds injectable). */
async function mountPanel(options?: {
  storage?: Record<string, unknown>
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
    },
    storage: options?.storage
  })
  // routeRequests lacks a type declaration but exists at runtime (Orca 1.4.281)
  const bridge = host as unknown as {
    routeRequests: (h: (name: string, input: unknown) => Promise<unknown>) => () => void
  }
  const router = createWorkerRouter(root)
  const stop = bridge.routeRequests(async (name, input) => {
    const injected = options?.beforeRequest?.(name, input)
    if (injected instanceof Error) {
      throw injected
    }
    return router.handler(name, input)
  })
  const view = await mount(panel, { host })
  return { view, stop, router }
}

/** Tree node (minimal type face of the drawnTree structure). */
interface TreeNode {
  type?: string
  props?: Record<string, unknown>
  children?: Array<TreeNode | string>
}

/** Whether the tree holds a node of the given type with the given prop key/value. */
function treeHasNode(node: TreeNode | string | null | undefined, type: string, key: string, value: unknown): boolean {
  if (!node || typeof node === 'string') {
    return false
  }
  if (node.type === type && node.props?.[key] === value) {
    return true
  }
  return (node.children ?? []).some((child) => treeHasNode(child, type, key, value))
}

/** All Text contents. */
function allTexts(view: { findAll: (q: { type: string }) => Array<{ text: string }> }): string[] {
  return view.findAll({ type: 'Text' }).map((element) => element.text)
}

/** Whether a button with the given text exists (file names render as Buttons, E-07). */
function hasButton(view: { findAll: (q: { type: string; text?: string }) => Array<{ text: string }> }, text: string): boolean {
  return view.findAll({ type: 'Button', text }).length > 0
}

/** Whether a Callout whose text contains needle exists (title and body read merged). */
function hasCalloutInclude(view: { findAll: (q: { type: string }) => Array<{ text: string }> }, needle: string): boolean {
  return view.findAll({ type: 'Callout' }).some((element) => element.text.includes(needle))
}

test('TC-011-1 文件树与统计：WIP 默认选中、提交联动、目录折叠、状态图标', async () => {
  await ensureFixture()
  try {
    // -- WIP selected by default → the lower region shows the file tree and stats immediately (wip.status source, untracked included) --
    const { view, stop } = await mountPanel()
    await view.settled()
    assert.deepEqual(view.errors, [], '树校验零错误')
    const texts = allTexts(view)
    assert(texts.some((value) => value.includes('2 files changed')), 'stat line should show 2 files changed')
    assert(hasButton(view, 'note.txt'), '未跟踪文件应在文件树')
    assert(hasButton(view, 'b.txt'), '修改文件应在文件树')
    // -- press a commit SHA → commit.files linkage (nested dirs + directory collapse) --
    const multiSha = await shaOf('多段修改')
    const shaButton = view
      .findAll({ type: 'Button' })
      .find((button) => button.text === multiSha.slice(0, 7))
    assert(shaButton !== undefined, '多段修改提交 SHA 短码应存在')
    await view.press(shaButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    const textsAfterCommit = allTexts(view)
    assert(textsAfterCommit.some((value) => value.includes('src/')), '目录行应渲染')
    assert(hasButton(view, 'util.txt'), '嵌套文件应渲染')
    assert(hasButton(view, 'a.txt'), '修改文件应渲染')
    // Directory collapse: collapsing src hides its descendants
    const dirToggle = view.findAll({ type: 'IconButton', label: 'Collapse directory' })[0]
    assert(dirToggle !== undefined, 'directory collapse button should exist')
    await view.press(dirToggle)
    await view.settled()
    assert(!hasButton(view, 'util.txt'), '折叠后嵌套文件应隐藏')
    // -- status letters: rename commit R / add A --
    const renameSha = await shaOf('重命名与新增')
    const renameButton = view
      .findAll({ type: 'Button' })
      .find((button) => button.text === renameSha.slice(0, 7))
    await view.press(renameButton)
    await view.settled()
    const renameTexts = allTexts(view)
    assert(hasButton(view, 'renamed.txt'), '重命名新路径应渲染')
    assert(renameTexts.includes('R'), '重命名状态字母 R 应渲染')
    assert(renameTexts.includes('A'), '新增状态字母 A 应渲染')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await git(root, 'checkout', '--', 'b.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

test('TC-011-1 diff 双模式：默认并排、行内重排不重取、内容行对齐', async () => {
  await ensureFixture()
  try {
    const { view, stop, router } = await mountPanel()
    await view.settled()
    const multiSha = await shaOf('多段修改')
    const shaButton = view.findAll({ type: 'Button' }).find((button) => button.text === multiSha.slice(0, 7))
    await view.press(shaButton)
    await view.settled()
    // Press file a.txt → first diff slice (first 3 hunks)
    const fileButton = view.findAll({ type: 'Button', text: 'a.txt' })[0]
    assert(fileButton !== undefined, '文件 a.txt 按压载体应存在')
    await view.press(fileButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    const diffTexts = allTexts(view)
    assert(diffTexts.some((value) => value.startsWith('@@')), 'hunk 头应渲染')
    assert(diffTexts.some((value) => value.includes('CHANGED-02')), '新增行内容应渲染')
    assert(diffTexts.some((value) => value === 'line02'), '旧侧行内容应渲染（并排双列）')
    const diffCallsBefore = router.calls.filter((call) => call.name === 'commit.diff').length
    assert.equal(diffCallsBefore, 1, 'diff 首片应只请求一次')
    // -- mode switch: re-layout only, no re-fetch --
    const inlineButton = view.findAll({ type: 'Button', text: 'Inline' })[0]
    assert(inlineButton !== undefined, 'inline mode button should exist')
    await view.press(inlineButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    assert(
      router.calls.filter((call) => call.name === 'commit.diff').length === diffCallsBefore,
      '模式切换不应重取数据'
    )
    const inlineTexts = allTexts(view)
    assert(inlineTexts.some((value) => value.includes('CHANGED-02')), '行内模式内容仍在')
    // Switch back to side-by-side
    const sideButton = view.findAll({ type: 'Button', text: 'Side-by-side' })[0]
    await view.press(sideButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    assert(
      router.calls.filter((call) => call.name === 'commit.diff').length === diffCallsBefore,
      '切回并排也不重取'
    )
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await git(root, 'checkout', '--', 'b.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

test('TC-011-2 大 diff 分片续取与 truncated 提示；空 diff（未跟踪文件）', async () => {
  await ensureFixture()
  try {
    const { view, stop } = await mountPanel()
    await view.settled()
    // -- multi-hunk slicing: first 3 of 4 hunks + fetch the 4th --
    const multiSha = await shaOf('多段修改')
    await view.press(view.findAll({ type: 'Button' }).find((button) => button.text === multiSha.slice(0, 7))!)
    await view.settled()
    await view.press(view.findAll({ type: 'Button', text: 'a.txt' })[0])
    await view.settled()
    assert(!allTexts(view).some((value) => value.includes('CHANGED-38')), '第 4 hunk 内容首片不含')
    const moreButton = view.findAll({ type: 'Button', text: 'Load earlier hunks' })[0]
    assert(moreButton !== undefined, 'load-more-hunks button should exist')
    await view.press(moreButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    assert(allTexts(view).some((value) => value.includes('CHANGED-38')), '续取后第 4 hunk 内容应渲染')
    // -- over-budget truncation hint --
    const bigSha = await shaOf('超大文件')
    await view.press(view.findAll({ type: 'Button' }).find((button) => button.text === bigSha.slice(0, 7))!)
    await view.settled()
    await view.press(view.findAll({ type: 'Button', text: 'big.txt' })[0])
    await view.settled()
    assert.deepEqual(view.errors, [], '截断场景树校验仍零错误（行窗口兜住节点预算）')
    assert(hasCalloutInclude(view, 'Content truncated'), 'truncation callout should render')
    assert(allTexts(view).some((value) => value.includes('Showing first')), 'row-window hint should render')
    // -- empty diff (a WIP untracked file has no diff against HEAD) --
    const wipButton = view.findAll({ type: 'Button', text: 'WIP' })[0]
    assert(wipButton !== undefined, 'WIP 行 SHA 按压载体应存在')
    await view.press(wipButton)
    await view.settled()
    await view.press(view.findAll({ type: 'Button', text: 'note.txt' })[0])
    await view.settled()
    assert(
      view.findAll({ type: 'EmptyState' }).some((element) => element.label === 'No diff content'),
      'empty-diff empty state should render'
    )
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await git(root, 'checkout', '--', 'b.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

test('TC-011-3 diff 取失败错误态与重试', async () => {
  await ensureFixture()
  try {
    let failDiffOnce = true
    const { view, stop } = await mountPanel({
      beforeRequest: (name) => (name === 'commit.diff' && failDiffOnce ? new Error('模拟 diff 失败') : undefined)
    })
    await view.settled()
    const multiSha = await shaOf('多段修改')
    await view.press(view.findAll({ type: 'Button' }).find((button) => button.text === multiSha.slice(0, 7))!)
    await view.settled()
    await view.press(view.findAll({ type: 'Button', text: 'a.txt' })[0])
    await view.settled()
    assert(hasCalloutInclude(view, 'Diff failed to load'), 'diff error state should render')
    failDiffOnce = false
    const retryButton = view.findAll({ type: 'Button', text: 'Retry' })[0]
    assert(retryButton !== undefined, 'diff retry button should exist')
    await view.press(retryButton)
    await view.settled()
    assert.deepEqual(view.errors, [])
    assert(allTexts(view).some((value) => value.startsWith('@@')), '重试后 hunk 应渲染')
    await view.unmount()
    stop()
  } finally {
    if (ready) {
      await git(root, 'checkout', '--', 'b.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})

test('TC-010 布局记忆：列宽预设档位与下区折叠持久化、重开恢复', async () => {
  await ensureFixture()
  try {
    // -- first mount: normal preset (refs base width 150px, message column grows) --
    const first = await mountPanel()
    await first.view.settled()
    assert(treeHasNode(first.view.drawnTree(), 'Box', 'width', 150), '标准档 refs 列宽 150 应存在')
    // Switch to wide → storage write + column width changes instantly (150 × 1.25 = 188)
    const widthSelect = first.view.findAll({ type: 'Select' })[2]
    assert(widthSelect !== undefined, '列宽预设下拉应存在')
    await first.view.select(widthSelect, 'wide')
    await first.view.settled()
    assert(treeHasNode(first.view.drawnTree(), 'Box', 'width', 188), '宽松档 refs 列宽 188 应存在')
    assert.equal(first.view.persisted.storage['layout.widthPreset'], 'wide', '列宽预设应写入 storage')
    // TC-010-2 dedicated column minimum (REQ-004): datetime 118 × 0.85 = 100 floors at 110
    await first.view.select(widthSelect, 'compact')
    await first.view.settled()
    assert(treeHasNode(first.view.drawnTree(), 'Box', 'width', 110), '紧凑档 datetime 列触底独立最小宽 110 应存在')
    await first.view.select(widthSelect, 'wide')
    await first.view.settled()
    // Collapse the lower region → storage write + file tree hidden
    const collapseButton = first.view.findAll({ type: 'IconButton', label: 'Collapse changes' })[0]
    assert(collapseButton !== undefined, 'lower-region collapse button should exist')
    await first.view.press(collapseButton)
    await first.view.settled()
    assert.equal(first.view.persisted.storage['layout.lowerCollapsed'], true, '下区折叠应写入 storage')
    assert(!hasButton(first.view, 'note.txt'), '折叠后文件树应隐藏')
    await first.view.unmount()
    first.stop()
    // -- reopen the panel (storage seed simulates a restart): layout restored --
    const second = await mountPanel({
      storage: {
        'layout.widthPreset': 'wide',
        'layout.lowerCollapsed': true
      }
    })
    await second.view.settled()
    assert.deepEqual(second.view.errors, [])
    assert(treeHasNode(second.view.drawnTree(), 'Box', 'width', 188), '重开后宽松档列宽应恢复')
    assert(!hasButton(second.view, 'note.txt'), '重开后下区折叠应恢复')
    // Expanding restores visibility
    const expandButton = second.view.findAll({ type: 'IconButton', label: 'Expand changes' })[0]
    await second.view.press(expandButton)
    await second.view.settled()
    assert(hasButton(second.view, 'note.txt'), '展开后文件树应恢复可见')
    await second.view.unmount()
    second.stop()
  } finally {
    if (ready) {
      await git(root, 'checkout', '--', 'b.txt').catch(() => undefined)
      await cleanup()
      ready = false
    }
  }
})
