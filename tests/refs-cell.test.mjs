// TC-004 unit half (REQ-003): refs-cell pure functions — primary-ref priority, extra-count dedup
// and expanded-list parity. Targets src/logic/refs-cell.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  badgeFlagsOf,
  clipTextByUnits,
  copyBranchLabelOf,
  ellipsizeLabel,
  extraRefCount,
  fullRefsOf,
  LABEL_MAX_CHARS,
  primaryRefOf,
  refsLinkStyleOf
} from '../src/logic/refs-cell.mjs'

/** Local branch names the classification consults (DP-20261201-05 REQ-008). */
const LOCAL_BRANCHES = new Set(['main', 'develop', 'feat/x'])

test('TC-004-1 正常：primaryRefOf 优先级 HEAD->分支 > 本地分支 > tag > 远程', () => {
  // HEAD arrow wins over everything else; its label is the bare branch name
  assert.deepEqual(primaryRefOf(['HEAD -> main', 'main', 'origin/main', 'tag: v1'], LOCAL_BRANCHES), {
    kind: 'head',
    label: 'main',
    tone: 'accent'
  })
  // No arrow: a local branch (no '/') beats tags and remotes
  assert.deepEqual(primaryRefOf(['develop', 'origin/develop', 'tag: v1'], LOCAL_BRANCHES), {
    kind: 'branch',
    label: 'develop',
    tone: 'accent'
  })
  // No local branch: a tag beats remotes
  assert.deepEqual(primaryRefOf(['tag: v1', 'origin/main'], LOCAL_BRANCHES), { kind: 'tag', label: 'v1', tone: 'success' })
  // Remotes only
  assert.deepEqual(primaryRefOf(['origin/main'], LOCAL_BRANCHES), { kind: 'remote', label: 'origin/main', tone: 'neutral' })
  // Detached bare HEAD renders the literal HEAD marker
  assert.deepEqual(primaryRefOf(['HEAD'], LOCAL_BRANCHES), { kind: 'head', label: 'HEAD', tone: 'warning' })
})

test('TC-004-2 边界：extraRefCount 去重 HEAD 箭头拆出的裸分支名', () => {
  // The bare 'main' duplicating 'HEAD -> main' is not counted again
  assert.equal(extraRefCount(['HEAD -> main', 'main', 'origin/main'], LOCAL_BRANCHES), 1)
  assert.equal(extraRefCount(['HEAD -> main', 'main'], LOCAL_BRANCHES), 0)
  assert.equal(extraRefCount(['develop', 'origin/develop', 'tag: v1', 'origin/HEAD'], LOCAL_BRANCHES), 3)
  assert.equal(extraRefCount(['main'], LOCAL_BRANCHES), 0)
})

test('TC-004-3 异常：空 refs 无主徽章且额外计数为 0', () => {
  assert.equal(primaryRefOf([], LOCAL_BRANCHES), null)
  assert.equal(extraRefCount([], LOCAL_BRANCHES), 0)
})

// ---- Acceptance fixes (DP-20261129-07 P1): expanded-list dedup (REQ-002), width-driven
// truncation (REQ-001) and the tooltip label cap (REQ-006) ----

test('TC-002-1 正常：fullRefsOf 排除主徽章项（与 extraRefCount 同口径），箭头拆分去重保留', () => {
  const refs = ['HEAD -> main', 'main', 'origin/main', 'tag: v1']
  assert.deepEqual(fullRefsOf(refs, LOCAL_BRANCHES), ['origin/main', 'tag: v1'])
  assert.equal(fullRefsOf(refs, LOCAL_BRANCHES).length, extraRefCount(refs, LOCAL_BRANCHES))
})

test('TC-002-2 边界：主徽章为 HEAD 箭头时展开列表不含箭头形与裸分支名', () => {
  const refs = ['HEAD -> main', 'main', 'tag: v1']
  assert.deepEqual(fullRefsOf(refs, LOCAL_BRANCHES), ['tag: v1'])
  assert.equal(fullRefsOf(refs, LOCAL_BRANCHES).length, extraRefCount(refs, LOCAL_BRANCHES))
  assert(!fullRefsOf(refs, LOCAL_BRANCHES).includes('HEAD -> main'), '不应含主徽章箭头形')
  assert(!fullRefsOf(refs, LOCAL_BRANCHES).includes('main'), '不应含主徽章裸分支名')
})

test('TC-002-3 异常：单额外 ref 与零额外 ref 行为正确', () => {
  assert.deepEqual(fullRefsOf(['develop', 'origin/develop'], LOCAL_BRANCHES), ['origin/develop'])
  assert.deepEqual(fullRefsOf(['main'], LOCAL_BRANCHES), [])
  assert.deepEqual(fullRefsOf([], LOCAL_BRANCHES), [])
})

test('TC-006-3 单元：超长 tooltip 文本按宿主 label 上限 1024 预省略', () => {
  assert.equal(LABEL_MAX_CHARS, 1024)
  const clipped = ellipsizeLabel('x'.repeat(1025))
  assert.equal(Array.from(clipped).length, 1024)
  assert.ok(clipped.endsWith('…'))
  // Exactly 1024 chars and short texts stay unclipped
  assert.equal(ellipsizeLabel('x'.repeat(1024)), 'x'.repeat(1024))
  assert.equal(ellipsizeLabel('short'), 'short')
})

// ---- DP-20261129-09 (REQ-003): unit-scale truncation — CJK counts 2 units, exactly the scale
// autofit unitsOf uses, so the budget and the fitted width agree; ASCII is byte-identical to the
// legacy per-character cut (REG-03) ----

test('TC-003 正常：clipTextByUnits 中文按 2 单位截断（25 单位预算 → 12 字+…）', () => {
  const text = '中文'.repeat(10) // 20 chars = 40 units
  assert.equal(clipTextByUnits(text, 25), '中文'.repeat(6) + '…')
  // 20 units → content limit 19 → 9 CJK chars (18 units) + '…'
  assert.equal(clipTextByUnits(text, 20), '中文中文中文中文中…')
})

test('TC-003 边界：纯 ASCII 截断结果与旧字符口径逐字节一致', () => {
  const filenameLike = '0123456789abcdefg' // 17 chars
  assert.equal(clipTextByUnits(filenameLike, 8), '0123456…')
  assert.equal(clipTextByUnits('0123456789abcdef', 16), '0123456789abcdef', '恰好放满不截')
  assert.equal(clipTextByUnits('short', 16), 'short')
  assert.equal(clipTextByUnits('', 5), '')
})

test('TC-003 边界：混合中英文按单位累计（ASCII 1 单位、中文 2 单位）', () => {
  // 'ab中文cd' = 2 + 4 + 2 = 8 units
  assert.equal(clipTextByUnits('ab中文cd', 8), 'ab中文cd')
  // 7 units → content limit 6 → 'ab中文' (6 units) + '…'
  assert.equal(clipTextByUnits('ab中文cd', 7), 'ab中文…')
})

test('TC-003 异常：预算 0/负数返回空串，预算 1 只留省略号', () => {
  assert.equal(clipTextByUnits('中文', 0), '')
  assert.equal(clipTextByUnits('中文', -3), '')
  assert.equal(clipTextByUnits('中文', 1), '…')
})

// ---- DP-20261201-05 (REQ-002 / REQ-006 / REQ-008): the local-branch name set classifies slash
// branches as branches, and the badge facts drive the status icons ----

test('TC-002-4 正常：名单内斜杠分支按本地分支分类（accent）并优先于 tag 与远端', () => {
  const localBranches = new Set(['feat/cfq/x'])
  assert.deepEqual(primaryRefOf(['feat/cfq/x', 'origin/feat/cfq/x', 'tag: v1'], localBranches), {
    kind: 'branch',
    label: 'feat/cfq/x',
    tone: 'accent'
  })
  assert.deepEqual(primaryRefOf(['HEAD -> feat/cfq/x', 'feat/cfq/x'], localBranches), {
    kind: 'head',
    label: 'feat/cfq/x',
    tone: 'accent'
  })
  assert.equal(extraRefCount(['HEAD -> feat/cfq/x', 'feat/cfq/x'], localBranches), 0, '箭头拆出的裸分支名仍去重')
  assert.deepEqual(fullRefsOf(['feat/cfq/x', 'origin/feat/cfq/x', 'tag: v1'], localBranches), ['origin/feat/cfq/x', 'tag: v1'])
})

test('TC-002-5 边界：名单外斜杠名仍按远端；同名 tag 与分支共存时分支优先', () => {
  const localBranches = new Set(['main'])
  assert.deepEqual(primaryRefOf(['origin/main'], localBranches), { kind: 'remote', label: 'origin/main', tone: 'neutral' })
  assert.deepEqual(primaryRefOf(['tag: v1', 'origin/main'], localBranches), { kind: 'tag', label: 'v1', tone: 'success' })
  assert.deepEqual(primaryRefOf(['main', 'tag: main'], localBranches), { kind: 'branch', label: 'main', tone: 'accent' })
})

test('TC-002-6 异常：tag、远端与游离 HEAD entry 恒无图标；entry 或 meta 为 null 同样全 false', () => {
  const meta = { isHead: true, pushed: true, worktree: true }
  const none = { head: false, pushed: false, worktree: false }
  assert.deepEqual(badgeFlagsOf({ kind: 'tag', label: 'main', tone: 'success' }, meta), none, '同名 tag 不命分支事实')
  assert.deepEqual(badgeFlagsOf({ kind: 'remote', label: 'origin/main', tone: 'neutral' }, meta), none)
  assert.deepEqual(badgeFlagsOf({ kind: 'head', label: 'HEAD', tone: 'warning' }, null), none, '游离 HEAD 没有分支事实')
  assert.deepEqual(badgeFlagsOf(null, meta), none)
  assert.deepEqual(badgeFlagsOf({ kind: 'branch', label: 'main', tone: 'accent' }, null), none)
  assert.deepEqual(badgeFlagsOf({ kind: 'branch', label: 'main', tone: 'accent' }, meta), { head: true, pushed: true, worktree: true })
  assert.deepEqual(badgeFlagsOf({ kind: 'head', label: 'main', tone: 'accent' }, { isHead: false, pushed: false, worktree: false }), none)
})

test('TC-003-1 正常：WIP 行连接线取泳道色、1px 且垂直居中', () => {
  assert.deepEqual(refsLinkStyleOf({ kind: 'wip', isHead: false }, '#ffb000'), {
    '--refs-link': '#ffb000',
    '--refs-link-w': '1px'
  })
})

test('TC-003-2 边界：HEAD 与普通提交行均为 1px 并垂直居中，颜色均取泳道色', () => {
  assert.deepEqual(refsLinkStyleOf({ kind: 'commit', isHead: true }, '#ffb000'), {
    '--refs-link': '#ffb000',
    '--refs-link-w': '1px'
  })
  assert.deepEqual(refsLinkStyleOf({ kind: 'commit', isHead: false }, '#dc267f'), {
    '--refs-link': '#dc267f',
    '--refs-link-w': '1px'
  })
})

test('TC-003-3 异常：isHead 缺失时按非当前行处理且不抛错', () => {
  assert.deepEqual(refsLinkStyleOf({ kind: 'commit' }, '#994f00'), {
    '--refs-link': '#994f00',
    '--refs-link-w': '1px'
  })
})

// ---- DP-20261221-02 (REQ-002 / REQ-003): the copy-branch label shares the primary-ref
// classification, so local branches, HEAD arrows and remote refs copy their full names while
// tag-primary and empty lists have nothing to copy ----

test('TC-004-1 正常：copyBranchLabelOf 按主徽标优先级取可复制分支名（HEAD 箭头/本地分支/远端）', () => {
  assert.equal(copyBranchLabelOf(['HEAD -> main', 'main', 'origin/main'], LOCAL_BRANCHES), 'main')
  assert.equal(copyBranchLabelOf(['develop'], LOCAL_BRANCHES), 'develop')
  assert.equal(copyBranchLabelOf(['origin/main'], LOCAL_BRANCHES), 'origin/main')
})

test('TC-004-2 边界：斜杠本地分支与远端引用复制完整名称，tag 主徽标返回 null', () => {
  assert.equal(copyBranchLabelOf(['feat/x'], LOCAL_BRANCHES), 'feat/x')
  assert.equal(copyBranchLabelOf(['origin/feat/x'], LOCAL_BRANCHES), 'origin/feat/x')
  assert.equal(copyBranchLabelOf(['tag: v1'], LOCAL_BRANCHES), null)
  assert.equal(copyBranchLabelOf(['tag: v1', 'origin/main'], LOCAL_BRANCHES), null)
})

test('TC-004-3 异常：空 refs 返回 null，仅有游离 HEAD 返回 HEAD', () => {
  assert.equal(copyBranchLabelOf([], LOCAL_BRANCHES), null)
  assert.equal(copyBranchLabelOf(['HEAD'], LOCAL_BRANCHES), 'HEAD')
})
