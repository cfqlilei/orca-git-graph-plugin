// TC-001 / TC-002 / TC-006 window model (plan §6.2.3.1 / §6.2.3.2): a window is a contiguous run
// of raw history rows built from graph.load blocks. Asserting the pure model here keeps the
// controller free of window arithmetic.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appendBlock,
  BLOCK_ROWS,
  canPrepend,
  CAP_ROWS,
  nextAppendCursor,
  nextPrependCursor,
  prependBlock,
  spanOf,
  windowEndOf,
  windowStartOf
} from '../src/logic/window.mjs'

/** Commit fixture row (the window model only reads sha/parents/refs). */
function row(sha) {
  return { sha, parents: [], refs: [] }
}

/**
 * Build one block fixture: `raw` raw rows, of which `visible` stay after the search filter.
 * @param {number} start raw cursor of the first row
 * @param {number} raw raw rows consumed
 * @param {number} [visible] visible rows (defaults to every raw row)
 */
function makeBlock(start, raw, visible = raw) {
  return { start, raw, commits: Array.from({ length: visible }, (_, i) => row(`c${start + i}`)) }
}

test('TC-006-4 边界：分块常量与宿主单次上限一致（BLOCK_ROWS=200，CAP_ROWS=1000）', () => {
  assert.equal(BLOCK_ROWS, 200)
  assert.equal(CAP_ROWS, 1000)
  assert.equal(CAP_ROWS % BLOCK_ROWS, 0, '上限按整块收口')
})

test('TC-001-1 正常：追加块按原始游标衔接，span 推进且行序不变、无丢弃', () => {
  const b0 = makeBlock(0, 200, 3)
  const b1 = makeBlock(200, 200, 2)
  const { blocks, dropped } = appendBlock([b0], b1)
  assert.deepEqual(dropped, [], '未超上限不裁剪')
  assert.equal(blocks.length, 2)
  assert.equal(spanOf(blocks), 400)
  assert.equal(windowStartOf(blocks), 0)
  assert.equal(windowEndOf(blocks), 400)
  assert.deepEqual(
    blocks.flatMap((block) => block.commits.map((commit) => commit.sha)),
    ['c0', 'c1', 'c2', 'c200', 'c201'],
    '追加在尾部，行序最新在前'
  )
})

test('TC-001-2 边界：追加块可见行为 0（搜索全过滤）时 span 仍按原始行推进', () => {
  const { blocks } = appendBlock([makeBlock(0, 200)], makeBlock(200, 200, 0))
  assert.equal(spanOf(blocks), 400)
  assert.equal(windowEndOf(blocks), 400)
  assert.equal(nextAppendCursor(blocks), 400, '游标按原始行推进，不看可见行数')
  assert.equal(blocks[1].commits.length, 0)
})

test('TC-002-1 正常：span 已达 1000 时追加 200 丢弃头块，span 回到 1000', () => {
  const blocks = [makeBlock(0, 200), makeBlock(200, 200), makeBlock(400, 200), makeBlock(600, 200), makeBlock(800, 200)]
  assert.equal(spanOf(blocks), 1000, '前置：窗口已满')
  const { blocks: next, dropped } = appendBlock(blocks, makeBlock(1000, 200))
  assert.equal(spanOf(next), 1000)
  assert.equal(windowStartOf(next), 200, '向下增长裁顶')
  assert.equal(windowEndOf(next), 1200)
  assert.equal(next.length, 5)
  assert.deepEqual(dropped, [blocks[0].commits], '按整块丢弃头块')
})

test('TC-002-2 边界：前插未超上限不裁剪；已满时丢弃尾块且 windowEnd 回退', () => {
  const roomy = prependBlock([makeBlock(200, 200), makeBlock(400, 200)], makeBlock(0, 200))
  assert.deepEqual(roomy.dropped, [])
  assert.equal(spanOf(roomy.blocks), 600, 'span 600 内前插不裁剪')

  const full = [makeBlock(200, 200), makeBlock(400, 200), makeBlock(600, 200), makeBlock(800, 200), makeBlock(1000, 200)]
  assert.equal(spanOf(full), 1000, '前置：窗口已满')
  const { blocks, dropped } = prependBlock(full, makeBlock(0, 200))
  assert.equal(spanOf(blocks), 1000)
  assert.equal(windowStartOf(blocks), 0)
  assert.equal(windowEndOf(blocks), 1000, '向上增长裁底')
  assert.deepEqual(dropped, [full[full.length - 1].commits], '按整块丢弃尾块')
})

test('TC-002-3 异常：单块超 CAP 保留该块；多块超 CAP 循环丢块直到 span 收口', () => {
  const oversized = appendBlock([], makeBlock(0, 1200, 1))
  assert.equal(oversized.blocks.length, 1, '只剩一块时不再丢弃')
  assert.equal(spanOf(oversized.blocks), 1200)
  assert.deepEqual(oversized.dropped, [])

  const chained = appendBlock([makeBlock(0, 800)], makeBlock(800, 800, 1))
  assert.equal(spanOf(chained.blocks), 800, '循环丢块直到 span ≤ CAP')
  assert.equal(windowStartOf(chained.blocks), 800)
  assert.deepEqual(chained.dropped, [makeBlock(0, 800).commits])
})

test('TC-006-1/2 正常：追加游标取 windowEnd，前插游标按整块回退，可前插以 windowStart>0 判定', () => {
  const blocks = [makeBlock(0, 200), makeBlock(200, 200)]
  assert.equal(nextAppendCursor(blocks), 400)
  assert.equal(nextPrependCursor(blocks), 0, 'windowStart=0 时前插游标钳到 0')
  assert.equal(canPrepend(blocks), false)

  const deeper = [makeBlock(400, 200)]
  assert.equal(nextPrependCursor(deeper), 200)
  assert.equal(canPrepend(deeper), true)

  const shallow = [makeBlock(100, 200)]
  assert.equal(nextPrependCursor(shallow), 0, 'windowStart 小于一块时钳到 0')
})

test('TC-006-5 边界：空窗口的 span 与游标归零，追加从首块开始', () => {
  assert.equal(spanOf([]), 0)
  assert.equal(windowStartOf([]), 0)
  assert.equal(windowEndOf([]), 0)
  assert.equal(nextAppendCursor([]), 0)
  assert.equal(nextPrependCursor([]), 0)
  assert.equal(canPrepend([]), false)
  const { blocks } = appendBlock([], makeBlock(0, 200, 1))
  assert.equal(spanOf(blocks), 200)
  assert.equal(canPrepend(blocks), false)
})
