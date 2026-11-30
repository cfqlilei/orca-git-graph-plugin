// TC-005 / TC-007 residue gate (P5): the in-panel diff is gone for good. Production code, worker
// code and the shipped artifact carry no diff renderer, parser, mode switch, hint or protocol
// symbol, the deleted modules stay deleted, and the worker no longer registers `commit.diff`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import activate from '../worker/main.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Symbols and selectors that only the removed in-panel diff used. */
const RESIDUE = [
  'DiffViewer',
  'diff-parse',
  'diffMode',
  'selectFileHint',
  'DiffHunk',
  'commit.diff',
  'diffHintVisibleOf',
  'diff-hunks',
  'diff-row'
]

/** Files the delete list removes whole; they must not come back. */
const DELETED_FILES = [
  'src/view/DiffViewer.tsx',
  'src/logic/diff-parse.mjs',
  'src/logic/diff-parse.d.mts',
  'worker/text-diff.mjs',
  'worker/diff-slice.mjs',
  'tests/diff-parse.test.mjs',
  'tests/host-diff.test.mjs'
]

/** Every file under dir, recursively. */
function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(...walk(full))
    } else {
      out.push(full)
    }
  }
  return out
}

/** Whether any residue symbol appears in the text. */
function hitsOf(text) {
  return RESIDUE.filter((symbol) => text.includes(symbol))
}

test('TC-005-1 正常：src/ 与 worker/ 生产代码对 diff 符号零命中', () => {
  const offenders = []
  for (const file of [...walk(join(repoRoot, 'src')), ...walk(join(repoRoot, 'worker'))]) {
    const hits = hitsOf(readFileSync(file, 'utf8'))
    if (hits.length > 0) {
      offenders.push(`${file.slice(repoRoot.length + 1)}: ${hits.join(', ')}`)
    }
  }
  assert.deepEqual(offenders, [], `生产代码仍有 diff 残留：${offenders.join('; ')}`)
})

test('TC-005-2 边界：产物 panel.html 不含 diff 渲染内容与选择提示', () => {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8')
  assert.deepEqual(hitsOf(html), [], '产物仍含已删除的 diff 符号')
  assert.equal(html.includes('.diff-state.hint'), false, '产物不应含提示门禁样式')
})

test('TC-005-3 异常：worker 不再注册 commit.diff', async () => {
  const handlers = new Map()
  await activate({
    api: { major: 1, minor: 13 },
    panels: {
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    },
    events: { on: () => ({ dispose: () => undefined }) },
    host: {
      async call() {
        throw new Error('the worker must not call the host during activation')
      },
      has: () => true
    },
    log: () => undefined
  })
  assert.equal(handlers.has('file.openDiff'), true, 'file.openDiff 仍在')
  assert.equal(handlers.has('commit.diff'), false, 'commit.diff 已移除')
})

test('TC-005-1 正常：删除清单中的模块文件不存在', () => {
  const survivors = DELETED_FILES.filter((rel) => existsSync(join(repoRoot, rel)))
  assert.deepEqual(survivors, [], `删除清单文件仍在：${survivors.join(', ')}`)
})
