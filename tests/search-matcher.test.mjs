import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compileSearch, parseSearchInput, workerSearchFields } from '../src/logic/search-matcher.mjs'

test('TC-012-1 正常：默认按 message 字段匹配', () => {
  const compiled = compileSearch('初始')
  assert.equal(compiled.field, 'message')
  assert.equal(compiled.text, '初始')
  assert.equal(compiled.test('初始提交'), true)
  assert.equal(compiled.test('其他提交'), false)
})

test('TC-012-1 正常：author: 前缀限定作者字段', () => {
  const compiled = compileSearch('author:张三')
  assert.equal(compiled.field, 'author')
  assert.equal(compiled.text, '张三')
  assert.equal(compiled.test('张三'), true)
  assert.equal(compiled.test('李四'), false)
})

test('TC-012-1 正常：sha: 前缀限定提交号字段', () => {
  const compiled = compileSearch('sha:abc1234')
  assert.equal(compiled.field, 'sha')
  assert.equal(compiled.test('abc1234def5678'), true)
  assert.equal(compiled.test('fff0000aaa'), false)
})

test('TC-012-1 正常：message: 前缀显式限定提交信息字段', () => {
  const compiled = compileSearch('message:修复')
  assert.equal(compiled.field, 'message')
  assert.equal(compiled.test('修复登录问题'), true)
})

test('TC-012-2 旧开关不影响大小写不敏感的文本搜索', () => {
  const plain = compileSearch('A.C', { regex: true, caseSensitive: true })
  assert.equal(plain.test('abc'), false)
  assert.equal(plain.test('a.c'), true)
  assert.equal(plain.test('A.C'), true)
})

test('TC-012-2 边界：空关键字匹配一切（含带字段前缀的空关键字）', () => {
  const empty = compileSearch('')
  assert.equal(empty.test('任意内容'), true)
  const emptyField = compileSearch('author:')
  assert.equal(emptyField.field, 'author')
  assert.equal(emptyField.test('任何人'), true)
})

test('TC-012-2 边界：字段前缀仅识别行首，正文含 author: 不拆字段', () => {
  const parsed = parseSearchInput('修复 author:文档 拼写')
  assert.equal(parsed.field, 'message')
  assert.equal(parsed.text, '修复 author:文档 拼写')
})

test('TC-012-3 异常：非正则模式不校验正则语法，特殊字符按字面量', () => {
  const compiled = compileSearch('[')
  assert.equal(compiled.test('数组 [1] 初始化'), true)
})

test('TC-012-1 正常：worker 侧搜索字段映射（sha 无 git 过滤对应，走面板本地过滤）', () => {
  assert.deepEqual(workerSearchFields('message'), ['message'])
  assert.deepEqual(workerSearchFields('author'), ['author'])
  assert.equal(workerSearchFields('sha'), null)
})
