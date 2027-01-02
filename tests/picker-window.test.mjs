import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickerTop, pickerWindow, missingRange, mergeWindow, nextIndex } from '../src/logic/picker-window.mjs'

test('每屏十行，首尾各三屏，中段五屏，部分可见的行也保留', () => {
  assert.deepEqual(pickerWindow(0, 240, 24, 111), [0, 30])
  assert.deepEqual(pickerWindow(1200, 240, 24, 111), [30, 80])
  assert.deepEqual(pickerWindow(1201, 240, 24, 111), [30, 81])
  assert.deepEqual(pickerWindow(2424, 240, 24, 111), [81, 111])
  assert.deepEqual(pickerWindow(0, 240, 24, 0), [0, 0])
  assert.deepEqual(pickerWindow(0, 1, 24, 100), [0, 3])
})

test('同一窗口不重复请求，双向滚动只取缺口，跳转跳过中间页', () => {
  const rows = new Map(Array.from({ length: 30 }, (_, i) => [i + 20, i]))
  assert.equal(missingRange(rows, [20, 50]), null)
  assert.deepEqual(missingRange(rows, [21, 51]), [50, 51])
  assert.deepEqual(missingRange(rows, [12, 42]), [12, 20])
  assert.deepEqual(missingRange(rows, [75, 100]), [75, 100])
})

test('合并窗口只保留目标区间，切换修订号不拼接旧行', () => {
  const old = { rows: new Map([[0, 'a'], [1, 'b']]), revision: 'r1', total: 3 }
  const page = { offset: 2, items: ['c'], revision: 'r1', total: 3 }
  assert.deepEqual([...mergeWindow(old, page, [1, 3]).rows], [[1, 'b'], [2, 'c']])
  assert.deepEqual([...mergeWindow(old, { ...page, revision: 'r2' }, [1, 3]).rows], [[2, 'c']])
  assert.equal(old.rows.size, 2)
})

test('方向键按全局索引循环，空列表不可选', () => {
  assert.equal(nextIndex(-1, -1, 111), 110)
  assert.equal(nextIndex(110, 1, 111), 0)
  assert.equal(nextIndex(-1, 1, 0), -1)
  assert.equal(nextIndex(19, 1, 111), 20)
})

test('组间距只在第二组起计入，列表末端高度与选中项定位一致', () => {
  assert.equal(pickerTop(10, 24), 240)
  assert.equal(pickerTop(0, 28, []), 0)
  assert.equal(pickerTop(3, 28, [0]), 84)
  const headers = [0, 3, 8]
  assert.deepEqual([0, 2, 3, 4, 8, 10].map(i => pickerTop(i, 28, headers)), [0, 56, 92, 120, 240, 296])
})

test('长列表滚动按全局组间距定位，跨页、首尾及过滤后不漂移', () => {
  const headers = Array.from({length:25}, (_, i) => i * 4)
  assert.deepEqual(pickerWindow(0, 28, 28, 100, headers), [0, 3])
  assert.deepEqual(pickerWindow(600, 28, 28, 100, headers), [18, 23])
  assert.deepEqual(pickerWindow(2964, 28, 28, 100, headers), [97, 100])
  const page = { items: ['树'], total: 100, revision: 'all', offset: 21, headers }
  const next = mergeWindow(null, page, [18, 23])
  assert.deepEqual(next.headers, headers)
  const filtered = mergeWindow(next, { ...page, total:2, offset:0, headers:[0], revision:'one' }, [0,2])
  assert.deepEqual(filtered.headers, [0])
})
