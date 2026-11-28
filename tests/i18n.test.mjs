// REQ-013 文案合规：i18n-zh.mjs 全量文案必须含中文（白名单技术记号除外）——面板无英文残留的源头门禁。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COLUMN_HEADERS, rowsShownLine, statLine, UI_TEXT } from '../src/i18n-zh.mjs'

/** 允许不含中文的技术记号（开关符号/固定英文缩写）。 */
const WHITELIST = new Set(['Aa', '.*', 'WIP', 'HEAD', '↑', '↓', 'SHA'])

/** 是否含中文字符。 */
function hasChinese(value) {
  return /[一-鿿]/.test(value)
}

test('REQ-013：UI_TEXT 全量文案含中文（白名单技术记号除外）且无空值', () => {
  const entries = Object.entries(UI_TEXT)
  assert(entries.length >= 60, `文案条目应覆盖上区/下区/搜索/布局（当前 ${entries.length}）`)
  const offenders = []
  for (const [key, value] of entries) {
    assert.equal(typeof value, 'string', `文案 ${key} 应为字符串`)
    assert.notEqual(value.trim(), '', `文案 ${key} 不应为空`)
    if (!hasChinese(value) && !WHITELIST.has(value)) {
      offenders.push(`${key}=${value}`)
    }
  }
  assert.deepEqual(offenders, [], `以下文案不含中文：${offenders.join(', ')}`)
})

test('REQ-013：七列表头全量中文（SHA 为固定技术记号）', () => {
  for (const [key, value] of Object.entries(COLUMN_HEADERS)) {
    assert.ok(hasChinese(value) || WHITELIST.has(value), `表头 ${key} 应含中文或属技术记号白名单`)
  }
})

test('REQ-013：拼装函数输出含中文', () => {
  assert.ok(hasChinese(statLine(3, 1, 1, 1)), '统计行应含中文')
  assert.ok(hasChinese(rowsShownLine(10, 20)), '行窗口提示应含中文')
  assert.equal(statLine(3, 1, 1, 1), '3 个文件变更　+1 ~1 -1', '统计行格式应为 N 个文件变更 +A ~M -D')
  assert.equal(rowsShownLine(10, 20), '已展示前 10 行（共 20 行）', '行窗口提示格式应正确')
})
