// TC-014 row copy items (REQ-007..011, plan DP-20261201-11 §6.2.3 item 2): the clipboard text each
// copy menu id resolves from the row and the panel facts, as a pure function so node --test covers
// the five value rules and the null cases.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowCopyTextOf } from '../src/logic/row-copy.mjs'

const SHA = 'c'.repeat(40)
const REMOTE = 'git@example.com:acme/fixture.git'
const PATH = '/ws/fixture'

/** One commit row view model carrying a refs decoration. */
function commitRow(refs) {
  return {
    kind: 'commit',
    sha: SHA,
    datetime: '2026-11-01 10:00',
    refs,
    message: 'm',
    author: 'A',
    files: null,
    insertions: null,
    deletions: null,
    isHead: false
  }
}

/** Panel facts with a local branch set, a remote and a workspace path. */
function ctxOf(overrides = {}) {
  return {
    localBranches: new Set(['main']),
    remoteUrl: REMOTE,
    workspacePath: PATH,
    ...overrides
  }
}

test('TC-014-1 正常：五个复制项各取到当前行的正确文本，SHA 为完整 40 位', () => {
  const row = commitRow(['HEAD -> main', 'main', 'tag: v1.0.0'])
  const ctx = ctxOf()
  assert.equal(rowCopyTextOf('copyBranch', row, ctx), 'main')
  assert.equal(rowCopyTextOf('copyTag', row, ctx), 'v1.0.0')
  assert.equal(rowCopyTextOf('copySha', row, ctx), SHA)
  assert.equal(rowCopyTextOf('copyRemote', row, ctx), REMOTE)
  assert.equal(rowCopyTextOf('copyPath', row, ctx), PATH)
  assert.equal(rowCopyTextOf('copySha', row, ctx).length, 40, 'SHA 取完整值而非 7 位短 SHA')
})

test('TC-014-1 正常：斜杠本地分支与普通分支徽标同样可取分支名', () => {
  const row = commitRow(['feature/x'])
  assert.equal(rowCopyTextOf('copyBranch', row, ctxOf({ localBranches: new Set(['feature/x']) })), 'feature/x')
  assert.equal(rowCopyTextOf('copyBranch', commitRow(['develop']), ctxOf()), 'develop')
})

test('TC-014-2 边界：主徽标为 tag 时分支项为 null，首个 tag 仍可复制', () => {
  const row = commitRow(['tag: v1.0.0'])
  const ctx = ctxOf()
  assert.equal(rowCopyTextOf('copyBranch', row, ctx), null)
  assert.equal(rowCopyTextOf('copyTag', row, ctx), 'v1.0.0')
})

test('TC-014-2 边界：主徽标为远端跟踪分支时分支项为 null', () => {
  const row = commitRow(['origin/main'])
  assert.equal(rowCopyTextOf('copyBranch', row, ctxOf()), null)
})

test('TC-014-2 边界：无 tag 时 tag 项为 null，无 refs 时分支项为 null', () => {
  const branchOnly = commitRow(['HEAD -> main'])
  assert.equal(rowCopyTextOf('copyTag', branchOnly, ctxOf()), null)
  assert.equal(rowCopyTextOf('copyBranch', commitRow([]), ctxOf()), null)
})

test('TC-014-2 边界：远端与路径未加载时对应复制项为 null', () => {
  const row = commitRow(['HEAD -> main'])
  const ctx = ctxOf({ remoteUrl: null, workspacePath: null })
  assert.equal(rowCopyTextOf('copyRemote', row, ctx), null)
  assert.equal(rowCopyTextOf('copyPath', row, ctx), null)
})

test('TC-014-3 异常：未知菜单 id 返回 null', () => {
  assert.equal(rowCopyTextOf('copyNothing', commitRow(['HEAD -> main']), ctxOf()), null)
  assert.equal(rowCopyTextOf('fetch', commitRow(['HEAD -> main']), ctxOf()), null)
})
