// TC-002 branch-name local validation (REQ-004, plan DP-20261201-11 §6.2.3 item 3): the dialog
// only checks the two rules it can explain locally; every other rule belongs to the host.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { branchNameErrorKey } from '../src/logic/branch-name.mjs'

test('TC-002-1 正常：合法分支名返回 null', () => {
  assert.equal(branchNameErrorKey('feature/x'), null)
  assert.equal(branchNameErrorKey('main'), null)
  assert.equal(branchNameErrorKey('  hotfix-1.2  '), null, '首尾空格 trim 后合法')
})

test('TC-002-2 边界：空串与纯空白返回必填键', () => {
  assert.equal(branchNameErrorKey(''), 'nameRequired')
  assert.equal(branchNameErrorKey('   '), 'nameRequired')
  assert.equal(branchNameErrorKey('\t\n'), 'nameRequired')
})

test('TC-002-3 异常：前导横线返回 leadingDash；含空格交由宿主校验', () => {
  assert.equal(branchNameErrorKey('-x'), 'leadingDash')
  assert.equal(branchNameErrorKey('  -x'), 'leadingDash', 'trim 后判前导横线')
  assert.equal(branchNameErrorKey('a b'), null, '中间空格不在本地规则内')
  assert.equal(branchNameErrorKey('feature/..'), null, '引用格式合法性由宿主校验')
})
