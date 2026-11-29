// TC-004 unit half (REQ-003): refs-cell pure functions — primary-ref priority, 16-char
// pre-ellipsis, extra-count dedup and the ahead/behind text. Targets src/logic/refs-cell.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aheadBehindText, ellipsizeRef, extraRefCount, primaryRefOf } from '../src/logic/refs-cell.mjs'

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
