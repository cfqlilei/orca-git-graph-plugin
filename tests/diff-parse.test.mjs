// TC-011 support: unified diff parsing pure functions (hunk header ranges / side-by-side row
// alignment / inline row stream). Target: src/logic/diff-parse.mjs (pure, node --test).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alignHunkLines, flattenHunkLines, parseHunkHeader } from '../src/logic/diff-parse.mjs'

test('正常：hunk 头解析出旧/新行号区间', () => {
  const head = parseHunkHeader('@@ -1,5 +2,6 @@ 函数签名')
  assert.deepEqual(head, { oldStart: 1, oldCount: 5, newStart: 2, newCount: 6 })
  const single = parseHunkHeader('@@ -3 +4 @@')
  assert.deepEqual(single, { oldStart: 3, oldCount: 1, newStart: 4, newCount: 1 })
})

test('正常：起始行号从 hunk 头起算，ctx 行双侧行号同步推进', () => {
  // Matches hunk header @@ -1,5 +2,6 @@
  const rows = alignHunkLines([' context', '-old1', '-old2', '+new1', ' context2'], { oldStart: 1, newStart: 2 })
  assert.equal(rows[0].kind, 'ctx')
  assert.equal(rows[0].oldLine, 1)
  assert.equal(rows[0].newLine, 2)
  // del/add block alignment: 2 dels + 1 add → one mod row + one del row
  assert.equal(rows[1].kind, 'mod')
  assert.equal(rows[1].oldLine, 2)
  assert.equal(rows[1].newLine, 3)
  assert.equal(rows[1].oldText, 'old1')
  assert.equal(rows[1].newText, 'new1')
  assert.equal(rows[2].kind, 'del')
  assert.equal(rows[2].oldLine, 3)
  assert.equal(rows[2].newLine, null)
  assert.equal(rows[2].oldText, 'old2')
  const last = rows[3]
  assert.equal(last.kind, 'ctx')
  assert.equal(last.oldLine, 4)
  assert.equal(last.newLine, 4)
  assert.equal(last.oldText, 'context2')
  assert.equal(last.newText, 'context2')
})

test('正常：del 块少于 add 块时剩余行为 add（新侧行号独占）', () => {
  const rows = alignHunkLines(['-old', '+n1', '+n2', '+n3'])
  assert.equal(rows[0].kind, 'mod')
  assert.equal(rows[0].oldText, 'old')
  assert.equal(rows[0].newText, 'n1')
  assert.equal(rows[1].kind, 'add')
  assert.equal(rows[1].oldLine, null)
  assert.equal(rows[1].newText, 'n2')
  assert.equal(rows[2].kind, 'add')
  assert.equal(rows[2].newText, 'n3')
})

test('正常：inline 行流保持 unified 顺序（先 del 块后 add 块）并带双侧行号', () => {
  // Matches hunk header @@ -1,? +2,? @@
  const rows = flattenHunkLines([' a', '-b', '+c'], { oldStart: 1, newStart: 2 })
  assert.deepEqual(
    rows.map((row) => row.kind),
    ['ctx', 'del', 'add']
  )
  assert.equal(rows[1].oldLine, 2)
  assert.equal(rows[1].newLine, null)
  assert.equal(rows[1].text, 'b')
  assert.equal(rows[2].oldLine, null)
  assert.equal(rows[2].newLine, 3)
  assert.equal(rows[2].text, 'c')
})

test('边界：0 起始行号（空文件新增）与无计数形态', () => {
  const head = parseHunkHeader('@@ -0,0 +1,3 @@')
  assert.deepEqual(head, { oldStart: 0, oldCount: 0, newStart: 1, newCount: 3 })
  const rows = alignHunkLines(['+x', '+y'], { oldStart: 0, newStart: 1 })
  assert.equal(rows[0].oldLine, null)
  assert.equal(rows[0].newLine, 1)
  assert.equal(rows[1].newLine, 2)
})

test('边界：行首空白与 \\ No newline 标记行处理', () => {
  // A ctx line whose prefix is a single space may carry an empty body
  const rows = alignHunkLines([' ', '+a'])
  assert.equal(rows[0].kind, 'ctx')
  assert.equal(rows[0].oldText, '')
  // The '\ No newline at end of file' marker line is skipped and does not count line numbers
  const rows2 = flattenHunkLines(['-a', '\\ No newline at end of file', '+b'])
  assert.equal(rows2.length, 2)
  assert.equal(rows2[1].text, 'b')
})

test('异常：非法 hunk 头返回 null，空行集返回空数组', () => {
  assert.equal(parseHunkHeader('## 非法头'), null)
  assert.equal(parseHunkHeader(''), null)
  assert.deepEqual(alignHunkLines([]), [])
  assert.deepEqual(flattenHunkLines([]), [])
})

test('正常：多段变化块行号连续推进（跨块不重置）', () => {
  const rows = alignHunkLines(['-x', ' mid', '-y', '+z'])
  // First block, del-only: old 1
  assert.equal(rows[0].kind, 'del')
  assert.equal(rows[0].oldLine, 1)
  // ctx: old 2 / new 1
  assert.equal(rows[1].oldLine, 2)
  assert.equal(rows[1].newLine, 1)
  // Second block, del+add aligned: old 3 / new 2
  assert.equal(rows[2].kind, 'mod')
  assert.equal(rows[2].oldLine, 3)
  assert.equal(rows[2].newLine, 2)
})
