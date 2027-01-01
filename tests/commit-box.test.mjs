// TC-016 commit-box visibility and submit gating (plan DP-20261208-02 §6.2.2): the pure rule the
// WIP commit box renders from — visibility follows the host capability, the submit button follows
// text + row counts + the write gate, and an empty index with changes asks for one auto-stage.
// Target: src/logic/commit-box.mjs#commitBoxOf
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commitBoxOf, commitMessageRows } from '../src/logic/commit-box.mjs'

/** Commit-box input with the baseline: host supports commit, one staged row, a ready message. */
function inputOf(overrides = {}) {
  return {
    stagedCount: 1,
    changesCount: 0,
    text: 'feat: x',
    busy: false,
    commitSupported: true,
    generating: false,
    ...overrides
  }
}

test('TC-016-1 正常：WIP、宿主支持、暂存 1 行 → visible 且文本非空时 canCommit', () => {
  assert.deepEqual(commitBoxOf(inputOf()), { visible: true, canCommit: true, needsStageFirst: false })
  assert.equal(commitBoxOf(inputOf({ text: '   ' })).canCommit, false, '空白文本不可提交')
  assert.equal(commitBoxOf(inputOf({ text: '' })).canCommit, false, '空文本不可提交')
})

test('TC-016-2 边界：宿主不支持提交 → visible=false', () => {
  assert.equal(commitBoxOf(inputOf({ commitSupported: false })).visible, false)
})

test('TC-016-2 边界：写动作在途 → canCommit=false', () => {
  assert.equal(commitBoxOf(inputOf({ busy: true })).canCommit, false)
})

test('TC-016-2 边界：生成提交信息期间提交按钮仍可用（生成不占写栅）', () => {
  assert.equal(commitBoxOf(inputOf({ generating: true })).canCommit, true)
})

test('TC-016-3 异常：暂存与更改皆空 → canCommit=false 且不需要先暂存', () => {
  assert.deepEqual(commitBoxOf(inputOf({ stagedCount: 0, changesCount: 0 })), {
    visible: true,
    canCommit: false,
    needsStageFirst: false
  })
})

test('TC-016-3 边界：暂存为空、更改非空 → 先暂存再提交', () => {
  const box = commitBoxOf(inputOf({ stagedCount: 0, changesCount: 2 }))
  assert.equal(box.canCommit, true)
  assert.equal(box.needsStageFirst, true)
})

test('TC-016-3 边界：已有暂存行时即使还有更改也只直接提交', () => {
  assert.equal(commitBoxOf(inputOf({ stagedCount: 1, changesCount: 3 })).needsStageFirst, false)
})

test('commit message rows grow only at line breaks and shrink on clear', () => {
  assert.equal(commitMessageRows('a'.repeat(200)), 2)
  assert.equal(commitMessageRows('a\nb'), 2)
  assert.equal(commitMessageRows('a\r\nb\r\n'), 3)
  assert.equal(commitMessageRows('\n'.repeat(11)), 12)
  assert.equal(commitMessageRows('\n'.repeat(12)), 12)
  assert.equal(commitMessageRows(''), 2)
})

test('commit message rows stop scanning after 64 Ki UTF-16 code units', () => {
  assert.equal(commitMessageRows('a'.repeat(64 * 1024 - 2) + '\n\n\n'), 3)
})
