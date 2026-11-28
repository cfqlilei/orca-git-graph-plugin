// TC-004 集成部分：worker 入口处理器注册与通道往返（假 orca 宿主对象驱动 activate）。
// 被测对象：worker/main.mjs#activate
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import activate from '../worker/main.mjs'
import { tmpRoot, cleanup, initRepo } from './helpers.mjs'

after(async () => {
  await cleanup()
})

/**
 * 构造假 orca 宿主对象：登记 handle 注册的处理器，供测试直接调用。
 * @param {string} rootPath workspace.list 返回的工作树根路径
 */
function fakeOrca(rootPath) {
  /** @type {Map<string, Function>} */
  const handlers = new Map()
  const posted = []
  const logs = []
  const eventHandlers = new Map()
  return {
    handlers,
    posted,
    logs,
    eventHandlers,
    panels: {
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      },
      post(event, payload) {
        posted.push({ event, payload })
      }
    },
    events: {
      on(event, handler) {
        eventHandlers.set(event, handler)
        return { dispose: () => eventHandlers.delete(event) }
      }
    },
    host: {
      async call(method) {
        assert.equal(method, 'workspace.list')
        return { workspaces: [{ id: 'ws-1', path: rootPath, branch: 'main', hostId: 'local' }], truncated: false }
      }
    },
    log(message) {
      logs.push(String(message))
    }
  }
}

test('TC-004 集成：ping 通道往返返回工作树根路径', async () => {
  const root = await tmpRoot()
  const orca = fakeOrca(root)
  await activate(orca)
  assert.ok(orca.handlers.has('ping'), 'ping 处理器已注册')
  const result = await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  assert.deepEqual(result, { ok: true, rootPath: root })
})

test('TC-004 集成：repos.scan 处理器返回扫描结果与 revision', async () => {
  const root = await tmpRoot()
  await initRepo(join(root, 'repo-a'))
  const orca = fakeOrca(root)
  await activate(orca)
  const result = await orca.handlers.get('repos.scan')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  assert.equal(result.repos.length, 1)
  assert.equal(result.repos[0].name, 'repo-a')
  assert.match(result.revision, /^[0-9a-f]{40}$/)
})

test('TC-004 集成：workspace.created/removed 事件清缓存（下次请求重新解析）', async () => {
  const root = await tmpRoot()
  const orca = fakeOrca(root)
  await activate(orca)
  assert.ok(orca.eventHandlers.has('workspace.created'))
  assert.ok(orca.eventHandlers.has('workspace.removed'))
  // 首次解析缓存
  await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  // 事件后缓存失效，重新走 workspace.list
  orca.eventHandlers.get('workspace.created')(undefined)
  const again = await orca.handlers.get('ping')({ workspaceId: 'ws-1' }, { panel: { id: 'p' }, signal: undefined })
  assert.equal(again.rootPath, root)
})

test('异常：请求缺少 workspaceId 时抛错（不兜底）', async () => {
  const root = await tmpRoot()
  const orca = fakeOrca(root)
  await activate(orca)
  await assert.rejects(
    () => orca.handlers.get('ping')({}, { panel: { id: 'p' }, signal: undefined }),
    /workspaceId/
  )
})
