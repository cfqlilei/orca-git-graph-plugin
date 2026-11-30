// TC-005 / TC-006 remote selection and toggle visibility (DP-20261201-01): the footer shows the
// origin URL when the repository has one, otherwise the first remote, and only offers the expand
// toggle when an address exists.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickRemoteUrl, showRemoteToggle } from '../src/logic/remote-url.mjs'

test('TC-005-1 正常：存在 origin 时取 origin（即使不是第一个）', () => {
  assert.equal(
    pickRemoteUrl([
      { name: 'upstream', url: 'git@example.com:team/upstream.git' },
      { name: 'origin', url: 'git@example.com:me/fork.git' }
    ]),
    'git@example.com:me/fork.git'
  )
})

test('TC-005-2 边界：无 origin 时取第一个远端地址', () => {
  assert.equal(
    pickRemoteUrl([
      { name: 'upstream', url: 'git@example.com:team/upstream.git' },
      { name: 'mirror', url: 'https://example.com/team/mirror.git' }
    ]),
    'git@example.com:team/upstream.git'
  )
})

test('TC-005-3 异常：空数组或缺失 url 返回 null', () => {
  assert.equal(pickRemoteUrl([]), null)
  assert.equal(pickRemoteUrl([{ name: 'origin' }]), null)
  assert.equal(pickRemoteUrl([{ name: 'upstream' }]), null)
})

test('TC-006 箭头可见性：只有存在远端地址时才渲染展开按钮', () => {
  assert.equal(showRemoteToggle(null), false)
  assert.equal(showRemoteToggle(''), false)
  assert.equal(showRemoteToggle('git@example.com:me/repo.git'), true)
})
