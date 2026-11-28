// TC-012 search matcher: field prefixes / case toggle / regex toggle / invalid regex returns an
// error object (never throws uncaught). Target: src/logic/search-matcher.mjs (pure, node --test).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compileSearch, parseSearchInput, workerSearchFields } from '../src/logic/search-matcher.mjs'

test('TC-012-1 正常：默认按 message 字段匹配', () => {
  const compiled = compileSearch('初始', {})
  assert.equal(compiled.ok, true)
  assert.equal(compiled.field, 'message')
  assert.equal(compiled.text, '初始')
  assert.equal(compiled.test('初始提交'), true)
  assert.equal(compiled.test('其他提交'), false)
})

test('TC-012-1 正常：author: 前缀限定作者字段', () => {
  const compiled = compileSearch('author:张三', {})
  assert.equal(compiled.ok, true)
  assert.equal(compiled.field, 'author')
  assert.equal(compiled.text, '张三')
  assert.equal(compiled.test('张三'), true)
  assert.equal(compiled.test('李四'), false)
})

test('TC-012-1 正常：sha: 前缀限定提交号字段', () => {
  const compiled = compileSearch('sha:abc1234', {})
  assert.equal(compiled.ok, true)
  assert.equal(compiled.field, 'sha')
  assert.equal(compiled.test('abc1234def5678'), true)
  assert.equal(compiled.test('fff0000aaa'), false)
})

test('TC-012-1 正常：message: 前缀显式限定提交信息字段', () => {
  const compiled = compileSearch('message:修复', {})
  assert.equal(compiled.ok, true)
  assert.equal(compiled.field, 'message')
  assert.equal(compiled.test('修复登录问题'), true)
})

test('TC-012-2 边界：默认大小写不敏感，开关打开后敏感', () => {
  const insensitive = compileSearch('ABC', {})
  assert.equal(insensitive.test('xabcx'), true)
  const sensitive = compileSearch('ABC', { caseSensitive: true })
  assert.equal(sensitive.test('xabcx'), false)
  assert.equal(sensitive.test('xABCx'), true)
})

test('TC-012-2 边界：正则开关打开后按正则匹配，关闭时点号为字面量', () => {
  const regex = compileSearch('fe.t', { regex: true })
  assert.equal(regex.test('feat 分支'), true)
  assert.equal(regex.test('fest'), true)
  const plain = compileSearch('a.c', {})
  assert.equal(plain.test('abc'), false)
  assert.equal(plain.test('a.c'), true)
})

test('TC-012-2 边界：空关键字匹配一切（含带字段前缀的空关键字）', () => {
  const empty = compileSearch('', {})
  assert.equal(empty.ok, true)
  assert.equal(empty.test('任意内容'), true)
  const emptyField = compileSearch('author:', {})
  assert.equal(emptyField.ok, true)
  assert.equal(emptyField.field, 'author')
  assert.equal(emptyField.test('任何人'), true)
})

test('TC-012-2 边界：字段前缀仅识别行首，正文含 author: 不拆字段', () => {
  const parsed = parseSearchInput('修复 author:文档 拼写')
  assert.equal(parsed.field, 'message')
  assert.equal(parsed.text, '修复 author:文档 拼写')
})

test('TC-012-2 边界：正则模式同样受大小写开关约束', () => {
  const insensitive = compileSearch('FE.T', { regex: true })
  assert.equal(insensitive.test('feat'), true)
  const sensitive = compileSearch('FE.T', { regex: true, caseSensitive: true })
  assert.equal(sensitive.test('feat'), false)
  assert.equal(sensitive.test('FEAT'), true)
})

test('TC-012-3 异常：非法正则返回错误对象，不抛未捕获', () => {
  const compiled = compileSearch('[', { regex: true })
  assert.equal(compiled.ok, false)
  assert.equal(typeof compiled.error, 'string')
  assert.notEqual(compiled.error, '')
  const unclosed = compileSearch('(?<name', { regex: true })
  assert.equal(unclosed.ok, false)
  assert.equal(typeof unclosed.error, 'string')
})

test('TC-012-3 异常：非正则模式不校验正则语法，特殊字符按字面量', () => {
  const compiled = compileSearch('[', {})
  assert.equal(compiled.ok, true)
  assert.equal(compiled.test('数组 [1] 初始化'), true)
})

test('TC-012-1 正常：worker 侧搜索字段映射（sha 无 git 过滤对应，走面板本地过滤）', () => {
  assert.deepEqual(workerSearchFields('message'), ['message'])
  assert.deepEqual(workerSearchFields('author'), ['author'])
  assert.equal(workerSearchFields('sha'), null)
})
