// TC-004 / TC-007 scroll triggers (plan §6.2.3.4): the view binds onScroll to these pure
// predicates, so the edge thresholds and the under-one-screen refill rule are asserted here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NEAR_EDGE_SCREENS, nearBottom, nearTop, shouldFill } from '../src/logic/scroll-window.mjs'

test('TC-004-1 正常：距底一屏判 nearBottom，距顶一屏判 nearTop', () => {
  assert.equal(nearBottom({ scrollTop: 450, clientHeight: 100, scrollHeight: 600 }), true, '450+100 ≥ 600-100')
  assert.equal(nearBottom({ scrollTop: 100, clientHeight: 100, scrollHeight: 600 }), false, '200 < 500')
  assert.equal(nearTop({ scrollTop: 100, clientHeight: 100 }), true)
  assert.equal(nearTop({ scrollTop: 300, clientHeight: 100 }), false)
  assert.equal(NEAR_EDGE_SCREENS, 1)
})

test('TC-004-2 边界：恰好等于阈值判真；clientHeight 为 0（未布局）全部判假', () => {
  assert.equal(nearBottom({ scrollTop: 400, clientHeight: 100, scrollHeight: 600 }), true, '500 ≥ 500 判真')
  assert.equal(nearBottom({ scrollTop: 399, clientHeight: 100, scrollHeight: 600 }), false)
  assert.equal(nearTop({ scrollTop: 100, clientHeight: 100 }), true, 'scrollTop 等于一屏判真')
  assert.equal(nearTop({ scrollTop: 101, clientHeight: 100 }), false)
  for (const clientHeight of [0, -1]) {
    assert.equal(nearBottom({ scrollTop: 0, clientHeight, scrollHeight: 600 }), false)
    assert.equal(nearTop({ scrollTop: 0, clientHeight }), false)
    assert.equal(
      shouldFill({ scrollHeight: 0, clientHeight, hasMoreOlder: true, loadingDirection: null }),
      false,
      '未布局时不触发补拉'
    )
  }
})

test('TC-007-1 正常：内容不满一屏、有更旧数据且空闲时触发续拉', () => {
  assert.equal(shouldFill({ scrollHeight: 200, clientHeight: 400, hasMoreOlder: true, loadingDirection: null }), true)
  assert.equal(shouldFill({ scrollHeight: 400, clientHeight: 400, hasMoreOlder: true, loadingDirection: null }), true, '恰好一屏也算不满')
})

test('TC-007-2 边界：hasMoreOlder=false、加载中或内容超一屏时都不续拉', () => {
  const base = { scrollHeight: 200, clientHeight: 400, hasMoreOlder: true, loadingDirection: null }
  assert.equal(shouldFill({ ...base, hasMoreOlder: false }), false, '没有更旧数据')
  assert.equal(shouldFill({ ...base, loadingDirection: 'older' }), false, '更旧方向在途')
  assert.equal(shouldFill({ ...base, loadingDirection: 'newer' }), false, '更新方向在途')
  assert.equal(shouldFill({ ...base, scrollHeight: 401 }), false, '内容超一屏')
})
