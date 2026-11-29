// TC-004 diff part (P4): the host returns both sides of one file; the worker turns them into
// unified hunks and slices them. Target: worker/text-diff.mjs, worker/diff-slice.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diffText } from '../worker/text-diff.mjs'
import { MAX_BYTES, MAX_HUNKS, sliceHunks } from '../worker/diff-slice.mjs'

/** 1..n numbered lines. */
function numbered(n) {
  return Array.from({ length: n }, (_, i) => `line${i + 1}`).join('\n') + '\n'
}

test('TC-004-1 正常：identical sides produce no hunks', () => {
  assert.deepEqual(diffText('a\nb\n', 'a\nb\n'), [])
  assert.deepEqual(diffText('', ''), [])
})

test('TC-004-1 正常：one insertion yields one hunk with 3 context lines', () => {
  const original = 'a\nb\nc\nd\ne\nf\ng\nh\n'
  const modified = 'a\nb\nc\nnew\nd\ne\nf\ng\nh\n'
  const hunks = diffText(original, modified)
  assert.equal(hunks.length, 1)
  assert.match(hunks[0].header, /^@@ -1,6 \+1,7 @@/)
  assert.ok(hunks[0].lines.includes('+new'))
  assert.equal(hunks[0].lines.filter((line) => line.startsWith(' ')).length, 6, '三个前文 + 三个后文')
})

test('TC-004-1 正常：changes farther apart than 2×context split into separate hunks', () => {
  const original = numbered(40)
  const modified = original
    .split('\n')
    .map((line, index) => ([2, 20, 38].includes(index + 1) ? `CHANGED-${index + 1}` : line))
    .join('\n')
  const hunks = diffText(original, modified)
  assert.equal(hunks.length, 3)
  for (const hunk of hunks) {
    assert.match(hunk.header, /^@@ -\d+,\d+ \+\d+,\d+ @@/)
    assert.ok(hunk.lines.some((line) => line.startsWith('-')), '每段都有删除行')
    assert.ok(hunk.lines.some((line) => line.startsWith('+')), '每段都有新增行')
  }
})

test('TC-004-2 边界：new file (empty original) is one pure-addition hunk', () => {
  const hunks = diffText('', numbered(5))
  assert.equal(hunks.length, 1)
  assert.match(hunks[0].header, /^@@ -0,0 \+1,5 @@/)
  assert.ok(hunks[0].lines.every((line) => line.startsWith('+')))
})

test('TC-004-2 边界：deleted file (empty modified) is one pure-deletion hunk', () => {
  const hunks = diffText(numbered(4), '')
  assert.equal(hunks.length, 1)
  assert.equal(hunks[0].lines.filter((line) => line.startsWith('-')).length, 4)
})

test('TC-004-1 正常：slice keeps ≤3 hunks and continues from the cursor', () => {
  const original = numbered(100)
  const modified = original.split('\n').map((line, index) => ([2, 20, 38, 56, 74].includes(index + 1) ? `CHANGED-${index + 1}` : line)).join('\n')
  const hunks = diffText(original, modified)
  assert.equal(hunks.length, 5)
  const first = sliceHunks(hunks, 0)
  assert.equal(first.hunks.length, MAX_HUNKS)
  assert.equal(first.hasMore, true)
  assert.equal(first.cursor, MAX_HUNKS)
  assert.equal(first.truncated, false)
  const second = sliceHunks(hunks, first.cursor)
  assert.equal(second.hunks.length, 2)
  assert.equal(second.hasMore, false)
  assert.equal(second.cursor, null)
})

test('TC-004-2 边界：one hunk over the byte budget is truncated, cursor stops', () => {
  const big = Array.from({ length: 2000 }, () => 'X'.repeat(40)).join('\n') + '\n'
  const hunks = diffText('', big)
  assert.equal(hunks.length, 1)
  assert.ok(Buffer.byteLength(hunks[0].lines.join('\n'), 'utf8') > MAX_BYTES)
  const sliced = sliceHunks(hunks, 0)
  assert.equal(sliced.truncated, true)
  assert.equal(sliced.hasMore, false)
  assert.equal(sliced.cursor, null)
  assert.ok(Buffer.byteLength(sliced.hunks[0].lines.join('\n'), 'utf8') <= MAX_BYTES)
})

test('TC-004-3 异常：cursor beyond the hunk list returns an empty tail', () => {
  const sliced = sliceHunks([{ header: '@@ -1 +1 @@', lines: [' a'] }], 5)
  assert.deepEqual(sliced.hunks, [])
  assert.equal(sliced.hasMore, false)
  assert.equal(sliced.cursor, null)
})
