// TC-006 classification part (P5): which panel error state a failed read lands in.
// Target: src/logic/error-kind.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyError, errorKindOfPing } from '../src/logic/error-kind.mjs'

test('TC-006-3 异常：unavailable code from the host means the owner host is unreachable', () => {
  const error = Object.assign(new Error('boom'), { code: 'unavailable' })
  assert.equal(classifyError(error), 'hostUnavailable')
})

test('TC-006-3 异常：ssh/unsupported-host wording maps to hostUnavailable without a code', () => {
  assert.equal(classifyError(new Error('this workspace lives on an SSH host')), 'hostUnavailable')
  assert.equal(classifyError(new Error('the workspace owner is unreachable')), 'hostUnavailable')
})

test('TC-006-1 正常：any other failure is readFailed', () => {
  assert.equal(classifyError(new Error('git history failed')), 'readFailed')
  assert.equal(classifyError('plain string'), 'readFailed')
  assert.equal(classifyError(Object.assign(new Error('bad params'), { code: 'invalid_params' })), 'readFailed')
})

test('TC-006-1 正常：ping answer decides between ready and hostTooOld', () => {
  assert.equal(errorKindOfPing({ ok: true }), null)
  assert.equal(errorKindOfPing({ ok: false, reason: 'hostTooOld' }), 'hostTooOld')
  assert.equal(errorKindOfPing({ ok: false }), 'hostTooOld')
})
