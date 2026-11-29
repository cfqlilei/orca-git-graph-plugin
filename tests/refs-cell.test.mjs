// TC-004 unit half (REQ-003): refs-cell pure functions — primary-ref priority, 16-char
// pre-ellipsis, extra-count dedup and the ahead/behind text. Targets src/logic/refs-cell.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aheadBehindText,
  clipTextByUnits,
  ellipsizeLabel,
  ellipsizeRef,
  extraRefCount,
  fullRefsOf,
  LABEL_MAX_CHARS,
  primaryRefOf
} from '../src/logic/refs-cell.mjs'

test('TC-004-1 正常：primaryRefOf 优先级 HEAD->分支 > 本地分支 > tag > 远程', () => {
  // HEAD arrow wins over everything else; its label is the bare branch name
  assert.deepEqual(primaryRefOf(['HEAD -> main', 'main', 'origin/main', 'tag: v1']), {
    kind: 'head',
    label: 'main',
    tone: 'accent'
  })
  // No arrow: a local branch (no '/') beats tags and remotes
  assert.deepEqual(primaryRefOf(['develop', 'origin/develop', 'tag: v1']), {
    kind: 'branch',
    label: 'develop',
    tone: 'accent'
  })
  // No local branch: a tag beats remotes
  assert.deepEqual(primaryRefOf(['tag: v1', 'origin/main']), { kind: 'tag', label: 'v1', tone: 'success' })
  // Remotes only
  assert.deepEqual(primaryRefOf(['origin/main']), { kind: 'remote', label: 'origin/main', tone: 'neutral' })
  // Detached bare HEAD renders the literal HEAD marker
  assert.deepEqual(primaryRefOf(['HEAD']), { kind: 'head', label: 'HEAD', tone: 'warning' })
})

test('TC-004-2 边界：ellipsizeRef 16 字符截断（15+…），恰好 16 不截', () => {
  assert.equal(ellipsizeRef('feature/very-long-name', 16), 'feature/very-lo…')
  assert.equal(ellipsizeRef('0123456789abcdef', 16), '0123456789abcdef')
  assert.equal(ellipsizeRef('short', 16), 'short')
  assert.equal(ellipsizeRef('0123456789abcdefg', 8), '0123456…')
})

test('TC-004-2 边界：extraRefCount 去重 HEAD 箭头拆出的裸分支名', () => {
  // The bare 'main' duplicating 'HEAD -> main' is not counted again
  assert.equal(extraRefCount(['HEAD -> main', 'main', 'origin/main']), 1)
  assert.equal(extraRefCount(['HEAD -> main', 'main']), 0)
  assert.equal(extraRefCount(['develop', 'origin/develop', 'tag: v1', 'origin/HEAD']), 3)
  assert.equal(extraRefCount(['main']), 0)
})

test('TC-004-2 边界：aheadBehindText 输出 ↑n ↓n 形态，无值输出空串', () => {
  assert.equal(aheadBehindText(2, 1), '↑2 ↓1')
  assert.equal(aheadBehindText(3, null), '↑3')
  assert.equal(aheadBehindText(null, 4), '↓4')
  assert.equal(aheadBehindText(null, null), '')
  assert.equal(aheadBehindText(0, 0), '')
})

test('TC-004-3 异常：空 refs 无主徽章且额外计数为 0', () => {
  assert.equal(primaryRefOf([]), null)
  assert.equal(extraRefCount([]), 0)
})

// ---- Acceptance fixes (DP-20261129-07 P1): expanded-list dedup (REQ-002), width-driven
// truncation (REQ-001) and the tooltip label cap (REQ-006) ----

test('TC-002-1 正常：fullRefsOf 排除主徽章项（与 extraRefCount 同口径），箭头拆分去重保留', () => {
  const refs = ['HEAD -> main', 'main', 'origin/main', 'tag: v1']
  assert.deepEqual(fullRefsOf(refs), ['origin/main', 'tag: v1'])
  assert.equal(fullRefsOf(refs).length, extraRefCount(refs))
})

test('TC-002-2 边界：主徽章为 HEAD 箭头时展开列表不含箭头形与裸分支名', () => {
  const refs = ['HEAD -> main', 'main', 'tag: v1']
  assert.deepEqual(fullRefsOf(refs), ['tag: v1'])
  assert.equal(fullRefsOf(refs).length, extraRefCount(refs))
  assert(!fullRefsOf(refs).includes('HEAD -> main'), '不应含主徽章箭头形')
  assert(!fullRefsOf(refs).includes('main'), '不应含主徽章裸分支名')
})

test('TC-002-3 异常：单额外 ref 与零额外 ref 行为正确', () => {
  assert.deepEqual(fullRefsOf(['develop', 'origin/develop']), ['origin/develop'])
  assert.deepEqual(fullRefsOf(['main']), [])
  assert.deepEqual(fullRefsOf([]), [])
})

test('TC-001 单元：ellipsizeRef 截断上限随列宽预算变化（21 截断 / 31 完整）', () => {
  assert.equal(ellipsizeRef('feature/very-long-branch-name', 21), 'feature/very-long-br…')
  assert.equal(ellipsizeRef('feature/very-long-branch-name', 31), 'feature/very-long-branch-name')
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
