// TC-004 通道部分：workspaceId → workspace.list 匹配 → 工作树根路径。
// 被测对象：worker/workspace-path.mjs#resolveWorkspacePath
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorkspacePath } from '../worker/workspace-path.mjs'

/** 构造仅含 host.call 的假 orca 对象，workspace.list 返回给定行。 */
function fakeOrca(workspaces, methods = {}) {
  return {
    host: {
      async call(method) {
        if (method === 'workspace.list') {
          return { workspaces, truncated: false }
        }
        if (methods[method]) {
          return methods[method]()
        }
        throw new Error(`unexpected host call: ${method}`)
      }
    }
  }
}

test('正常：workspaceId 命中 workspace.list 行，返回该行 path', async () => {
  const orca = fakeOrca([
    { id: 'identity:abc', path: '/repos/main-wt', branch: 'main', hostId: 'local' },
    { id: 'folder:x', path: '/repos/plain', branch: null, hostId: 'local' }
  ])
  const path = await resolveWorkspacePath(orca, 'identity:abc')
  assert.equal(path, '/repos/main-wt')
})

test('正常：folder 类型工作区同样按 id 匹配', async () => {
  const orca = fakeOrca([{ id: 'folder:x', path: '/repos/plain', branch: null, hostId: null }])
  assert.equal(await resolveWorkspacePath(orca, 'folder:x'), '/repos/plain')
})

test('异常：workspaceId 无命中行时抛错（不兜底）', async () => {
  const orca = fakeOrca([{ id: 'identity:abc', path: '/repos/main-wt' }])
  await assert.rejects(() => resolveWorkspacePath(orca, 'identity:missing'), /missing/)
})

test('异常：workspace.list 返回空列表时抛错', async () => {
  const orca = fakeOrca([])
  await assert.rejects(() => resolveWorkspacePath(orca, 'identity:abc'), /abc/)
})
