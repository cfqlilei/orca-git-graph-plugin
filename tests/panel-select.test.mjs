// TC-009/TC-003/TC-006 selectors (REQ-003 / REQ-005 / REQ-007 / REQ-009): the table and search
// decisions the components panel made inside JSX, extracted as pure functions so the html view
// stays a thin shell.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  autofitRowsOf,
  branchFocusOf,
  branchLookupOf,
  colWidthOf,
  filterRowsBySearch,
  graphContentWidth,
  graphWidthOf,
  layoutInputOf,
  messageTextOf,
  refsCellOf,
  refsIconPxOf,
  refsLinkOf,
  searchParamOf,
  wipVisibleOf
} from '../src/state/select.mjs'
import { changesTextOf } from '../src/logic/changes-cell.mjs'
import { graphWidthFloorOf } from '../src/logic/table-metrics.mjs'
import { fullRefsOf } from '../src/logic/refs-cell.mjs'
import { REFS_ICON_GAP_PX, REFS_ICON_PX } from '../src/logic/table-metrics.mjs'
import { compileSearch } from '../src/logic/search-matcher.mjs'

/** Branch lookup fixture: main is checked out, pushed and carried by one worktree. */
function mainLookup() {
  return branchLookupOf([{ name: 'main', sha: 'h1', isHead: true, pushed: true, worktree: '/w' }])
}

/** Lookup without any branch facts (no icons, name-only classification). */
function emptyLookup() {
  return branchLookupOf([])
}

/** Row fixture (TableRowVM-shaped). */
function row(sha, overrides = {}) {
  return {
    kind: 'commit',
    sha,
    datetime: '',
    refs: [],
    message: `msg ${sha}`,
    author: 'Alice',
    files: null,
    insertions: null,
    deletions: null,
    isHead: false,
    ...overrides
  }
}

test('TC-003-1 正常：colWidthOf 覆盖优先，否则基准宽 × 预设缩放并夹到列地板', () => {
  assert.equal(colWidthOf({}, 'refs', 1), 150)
  assert.equal(colWidthOf({ refs: 210 }, 'refs', 1), 210, 'autofit 覆盖优先')
  assert.equal(colWidthOf({}, 'refs', 0.85), 128, '150 × 0.85 = 128')
  assert.equal(colWidthOf({}, 'datetime', 0.5), 88, '夹到 datetime 地板 88')
})

test('TC-003-2 边界：graphContentWidth 为泳道数 × 槽宽 + 两侧留白', () => {
  assert.equal(graphContentWidth(0, 11), 8)
  assert.equal(graphContentWidth(5, 11), 63)
  assert.equal(graphContentWidth(5, 16), 88)
})

test('TC-003-1 正常：refsCellOf 主徽标取 HEAD 箭头拆出的分支，计数为折叠引用数', () => {
  const refs = ['HEAD -> main', 'main', 'origin/main', 'tag: v1']
  assert.deepEqual(refsCellOf(row('a', { refs }), mainLookup()), {
    primary: { kind: 'head', label: 'main', tone: 'accent' },
    extra: 2,
    flags: { head: true, pushed: true, worktree: '/w' }
  })
  assert.equal(fullRefsOf(refs, mainLookup().names).length, 2, '远端名在折叠列表中，条数与 +N 一致')
})

test('TC-003-2 边界：WIP 行 refs 为当前分支时主徽标即该分支，计数 0', () => {
  assert.deepEqual(refsCellOf(row('WIP', { kind: 'wip', refs: ['main'] }), mainLookup()), {
    primary: { kind: 'branch', label: 'main', tone: 'accent' },
    extra: 0,
    flags: { head: true, pushed: true, worktree: '/w' }
  })
})

test('TC-003-3 异常：空引用无主徽标且计数为 0', () => {
  assert.deepEqual(refsCellOf(row('a'), mainLookup()), {
    primary: null,
    extra: 0,
    flags: { head: false, pushed: false, worktree: null }
  })
})

test('TC-007-1 正常：searchParamOf 只对 message/author 产出 worker 参数，sha 与空查询不发参数', () => {
  const compiled = compileSearch('fix', {})
  assert.deepEqual(searchParamOf(compiled, false), { text: 'fix', caseSensitive: false, fields: ['message'] })
  assert.equal(searchParamOf(compileSearch('sha:abc', {}), false), undefined, 'sha 无 git 过滤对应，本地过滤')
  assert.equal(searchParamOf(compileSearch('', {}), false), undefined, '空查询不带参数')
  assert.equal(searchParamOf({ ok: false, error: 'bad' }, false), undefined, '非法正则不带参数')
  assert.deepEqual(searchParamOf(compileSearch('author:bob', {}), true), { text: 'bob', caseSensitive: true, fields: ['author'] })
})

test('TC-007-2 边界：filterRowsBySearch 按字段本地过滤（sha 过滤只在面板侧发生）', () => {
  const rows = [row('abc1234'), row('def5678', { message: 'other' })]
  const all = filterRowsBySearch(rows, compileSearch('', {}))
  assert.equal(all.length, 2)
  const shaOnly = filterRowsBySearch(rows, compileSearch('sha:abc', {}))
  assert.deepEqual(shaOnly.map((item) => item.sha), ['abc1234'])
  const messageHit = filterRowsBySearch(rows, compileSearch('msg', {}))
  assert.deepEqual(messageHit.map((item) => item.sha), ['abc1234'], '只有首行消息命中')
})

test('TC-007-3 异常：非法正则不过滤（保持全量，红框由状态机另行标记）', () => {
  const rows = [row('a')]
  assert.deepEqual(filterRowsBySearch(rows, { ok: false, error: 'bad' }), rows)
})

test('TC-009 附带：layoutInputOf 在 WIP 可见时置顶虚拟提交，wipVisibleOf 要求 HEAD 与变更同时存在', () => {
  const commits = [{ sha: 'h1', parents: ['p'], refs: ['main'] }]
  assert.deepEqual(layoutInputOf(commits, { wipVisible: true, headSha: 'h1' }), [
    { sha: 'WIP', parents: ['h1'], refs: [] },
    commits[0]
  ])
  assert.deepEqual(layoutInputOf(commits, { wipVisible: false, headSha: 'h1' }), commits)
  assert.equal(wipVisibleOf({ files: [{}], summary: { add: 0, mod: 0, del: 0 } }, 'h1', 'all'), true)
  assert.equal(wipVisibleOf({ files: [], summary: { add: 0, mod: 0, del: 0 } }, 'h1', 'all'), false)
  assert.equal(wipVisibleOf({ files: [{}], summary: { add: 0, mod: 0, del: 0 } }, null, 'all'), false)
  assert.equal(wipVisibleOf(null, 'h1', 'all'), false)
})

// ---- DP-20261201-03 (REQ-002 / REQ-004): the branch filter is the one focus source ----

test('TC-014-1 正常：branchFocusOf 只为命中列表的具体分支返回 tip', () => {
  const branches = [
    { name: 'main', sha: 'h1' },
    { name: 'feature', sha: 'f1' }
  ]
  assert.deepEqual(branchFocusOf('feature', branches), { name: 'feature', sha: 'f1' })
  assert.equal(branchFocusOf('main', branches).sha, 'h1', 'HEAD 分支同样是具体分支聚焦')
  assert.equal(branchFocusOf('all', branches), null, '全部分支档不聚焦')
  assert.equal(branchFocusOf('current', branches), null, '当前分支档不聚焦')
  assert.equal(branchFocusOf('missing', branches), null, '列表未命中的分支不聚焦')
  assert.equal(branchFocusOf('feature', []), null, '空列表不聚焦')
  assert.equal(branchFocusOf('feature', [{ name: 'feature' }]), null, '缺 sha 不兜底')
})

test('TC-014-2 边界：wipVisibleOf 只在 all/current 档显示 WIP', () => {
  const wip = { files: [{}], summary: { add: 0, mod: 0, del: 0 } }
  assert.equal(wipVisibleOf(wip, 'h1', 'all'), true)
  assert.equal(wipVisibleOf(wip, 'h1', 'current'), true)
  assert.equal(wipVisibleOf(wip, 'h1', 'feature'), false, '具体分支档隐藏 WIP')
  assert.equal(wipVisibleOf(wip, 'h1', 'main'), false, '命中 HEAD 的具体分支同样隐藏 WIP')
  assert.equal(wipVisibleOf({ files: [] }, 'h1', 'feature'), false)
})

test('TC-005-1 正常：messageTextOf 在 fit 覆盖下按单位预算截断，grow 模式按字符上限省略', () => {
  const long = '中'.repeat(40)
  // Fit width 200px → 25 units; 40 CJK chars = 80 units → 12 chars (24 units) + ellipsis (1 unit)
  const fitted = messageTextOf(long, { fitWidth: 200 })
  assert.equal(fitted.endsWith('…'), true)
  assert.equal(Array.from(fitted).length, 13, '25 单位预算：24 单位内容 + 省略号')
  assert.equal(messageTextOf('short', { fitWidth: 200 }), 'short')
  const grow = messageTextOf('x'.repeat(100), { fitWidth: null })
  assert.equal(Array.from(grow).length, 64, 'grow 模式上限 64 字符')
})

// ---- graph column width semantics (20261201 graph narrow/scroll, TC-001): the override wins ----
// ---- over the lane content width and floors at 24px; autofit row projection stays untouched  ----

test('TC-001-1 正常：无覆盖时列宽等于内容宽（laneCount × slotPx + 8）', () => {
  assert.equal(graphContentWidth(5, 11), 63)
  assert.equal(graphWidthOf(0, 11, undefined), 8)
  assert.equal(graphWidthOf(5, 11, undefined), 63)
  assert.equal(graphWidthOf(5, 16, null), 88)
})

test('TC-001-2 边界：覆盖优先于内容宽，低于 24px 时夹到 24', () => {
  assert.equal(graphWidthOf(5, 11, 40), 40, '低于内容宽的覆盖被采纳（缩窄不等于裁切）')
  assert.equal(graphWidthOf(5, 11, 10), 24, '覆盖下限 24px')
  assert.equal(graphWidthOf(5, 11, 120), 120)
})

test('TC-001-4 边界：内容宽低于 24px 时地板取内容宽，提交值与渲染值一致', () => {
  assert.equal(graphWidthFloorOf(graphContentWidth(1, 11)), 19, '单泳道窄档内容宽 19，地板随之降到 19')
  assert.equal(graphWidthOf(1, 11, 19), 19, '拖到地板的提交值 19 必须原样渲染（旧实现渲染成 24）')
  assert.equal(graphWidthOf(1, 11, 10), 19, '更小的覆盖同样夹到内容宽 19')
  assert.equal(graphWidthFloorOf(graphContentWidth(5, 11)), 24, '内容宽足够时地板仍是 24')
})

test('TC-001-3 异常：非有限数字覆盖回退内容宽', () => {
  assert.equal(graphWidthOf(5, 11, NaN), 63)
  assert.equal(graphWidthOf(5, 11, Infinity), 63)
  assert.equal(graphWidthOf(5, 11, '90'), 63)
})

test('TC-013-1 正常：autofitRowsOf 投影含 changes 文本且与 changesTextOf 一致', () => {
  const rows = [
    row('abcdef1234567890', {
      refs: ['HEAD -> main', 'main', 'origin/main', 'tag: v1'],
      message: 'fix: x',
      author: 'Alice',
      datetime: '2026/11/01 10:00',
      files: 5,
      insertions: 120,
      deletions: 34
    })
  ]
  const [projected] = autofitRowsOf(rows, emptyLookup())
  assert.deepEqual(projected, {
    refs: 'main +2',
    message: 'fix: x',
    author: 'Alice',
    datetime: '2026/11/01 10:00',
    sha: 'abcdef1',
    changes: '5'
  })
  assert.equal(projected.changes, changesTextOf(rows[0]))
})

test('TC-013-2 边界：无统计行 changes 为空串，WIP 行 sha 显示 WIP', () => {
  const [empty] = autofitRowsOf([row('abc1234')], emptyLookup())
  assert.equal(empty.changes, '')
  const [wip] = autofitRowsOf([row('WIP', { kind: 'wip', files: 2, insertions: 3, deletions: 1 })], emptyLookup())
  assert.equal(wip.sha, 'WIP')
  assert.equal(wip.changes, '2', '变更列只按文件数度量')
})

test('TC-013-3 异常：空行列表返回空数组', () => {
  assert.deepEqual(autofitRowsOf([], emptyLookup()), [])
})

// ---- DP-20261201-04 (REQ-009): the refs autofit text matches what the cell renders ----

test('TC-006-1 正常：refs 测量文本为主徽标 + 计数，不是全部引用拼串', () => {
  const [projected] = autofitRowsOf([row('a', { refs: ['HEAD -> main', 'main', 'origin/main', 'tag: v1'] })], emptyLookup())
  assert.equal(projected.refs, 'main +2')
})

test('TC-006-2 边界：无折叠引用时测量文本只有主徽标', () => {
  assert.equal(autofitRowsOf([row('a', { refs: ['develop'] })], emptyLookup())[0].refs, 'develop')
})

test('TC-006-3 异常：空引用测量文本为空串，WIP 行带 WIP 前缀', () => {
  assert.equal(autofitRowsOf([row('a')], emptyLookup())[0].refs, '')
  assert.equal(autofitRowsOf([row('WIP', { kind: 'wip', refs: ['main'] })], emptyLookup())[0].refs, 'WIP main')
  assert.equal(autofitRowsOf([row('WIP', { kind: 'wip' })], emptyLookup())[0].refs, 'WIP', '游离 HEAD 的 WIP 行只有 WIP')
})

// ---- DP-20261201-05 (REQ-001..004 / REQ-008 / REQ-009): the branch lookup feeds both the ref
// classification and the badge status icons; the icon width joins the refs autofit ----

test('TC-003-1 正常：branchLookupOf 以名字集合分类、以事实表驱动图标', () => {
  const lookup = branchLookupOf([
    { name: 'main', sha: 'h1', isHead: true, pushed: true, worktree: '/w' },
    { name: 'feat/x', sha: 'f1', isHead: false, pushed: false, worktree: null }
  ])
  assert.deepEqual([...lookup.names].sort(), ['feat/x', 'main'])
  assert.deepEqual(lookup.meta.get('main'), { isHead: true, pushed: true, worktree: '/w' })
  assert.deepEqual(lookup.meta.get('feat/x'), { isHead: false, pushed: false, worktree: null })
})

test('TC-003-2 边界：分支不在名单时 flags 全 false 且分类回落到斜杠规则；展开条数与 +N 一致', () => {
  const lookup = mainLookup()
  assert.deepEqual(refsCellOf(row('a', { refs: ['feat/x'] }), lookup), {
    primary: { kind: 'remote', label: 'feat/x', tone: 'neutral' },
    extra: 0,
    flags: { head: false, pushed: false, worktree: null }
  })
  const refs = ['HEAD -> main', 'main', 'origin/main', 'tag: v1']
  assert.equal(fullRefsOf(refs, lookup.names).length, refsCellOf(row('a', { refs }), lookup).extra)
})

test('TC-003-3 异常：空 branchList 不抛错，所有 flags 为 false', () => {
  assert.deepEqual(refsCellOf(row('a', { refs: ['main'] }), emptyLookup()), {
    primary: { kind: 'branch', label: 'main', tone: 'accent' },
    extra: 0,
    flags: { head: false, pushed: false, worktree: null }
  })
})

test('TC-004-2 边界：refsIconPxOf 按图标数量累计，零枚为 0', () => {
  assert.equal(refsIconPxOf({ head: false, pushed: false, worktree: null }), 0)
  assert.equal(refsIconPxOf({ head: true, pushed: false, worktree: null }), REFS_ICON_PX)
  assert.equal(refsIconPxOf({ head: true, pushed: true, worktree: null }), 2 * REFS_ICON_PX + REFS_ICON_GAP_PX)
  assert.equal(refsIconPxOf({ head: true, pushed: true, worktree: '/w' }), 3 * REFS_ICON_PX + 2 * REFS_ICON_GAP_PX)
})

// ---- DP-20261201-05 (REQ-001): the refs badge connector state ----

test('TC-001-1 正常：普通分支行的连接线为 accent tone 且非当前行', () => {
  assert.deepEqual(refsLinkOf(row('a', { refs: ['main'] }), mainLookup().names), { tone: 'accent', current: false })
})

test('TC-001-2 边界：HEAD 行与 WIP 行都是当前行', () => {
  assert.deepEqual(refsLinkOf(row('a', { refs: ['main'], isHead: true }), mainLookup().names), { tone: 'accent', current: true })
  assert.deepEqual(refsLinkOf(row('WIP', { kind: 'wip', refs: ['main'] }), mainLookup().names), { tone: 'accent', current: true })
})

test('TC-001-3 异常：无引用行无线，tag 行与远端行各取自己的 tone', () => {
  assert.equal(refsLinkOf(row('a'), mainLookup().names), null)
  assert.deepEqual(refsLinkOf(row('a', { refs: ['tag: v1'] }), mainLookup().names), { tone: 'success', current: false })
  assert.deepEqual(refsLinkOf(row('a', { refs: ['origin/old'] }), mainLookup().names), { tone: 'neutral', current: false })
})
