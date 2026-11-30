// TC-002 path split for the footer middle ellipsis (DP-20261201-01): the last segment stays fixed
// and the leading text is the shrinkable part, so a long workspace path keeps its directory name.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitLocation } from '../src/logic/location-text.mjs'

test('TC-002-1 正常：POSIX 多段路径分出可收缩头与末尾目录名', () => {
  assert.deepEqual(splitLocation('/srv/me/orca-docs.worktrees/feat-cfq-feat1'), {
    head: '/srv/me/orca-docs.worktrees/',
    tail: 'feat-cfq-feat1'
  })
  assert.deepEqual(splitLocation('src/view/panel.css'), { head: 'src/view/', tail: 'panel.css' })
})

test('TC-002-2 边界：Windows 反斜杠路径取最后一段；根路径整串作为尾部', () => {
  assert.deepEqual(splitLocation('C:\\Users\\me\\repo'), { head: 'C:\\Users\\me\\', tail: 'repo' })
  assert.deepEqual(splitLocation('C:\\'), { head: '', tail: 'C:\\' })
  assert.deepEqual(splitLocation('/'), { head: '', tail: '/' })
  // A bare name has no separator: it is all tail
  assert.deepEqual(splitLocation('repo'), { head: '', tail: 'repo' })
})

test('TC-002-3 异常：空串返回空字段且不抛错', () => {
  assert.deepEqual(splitLocation(''), { head: '', tail: '' })
})
