// TC-012 host call adapter (REQ-015): every worker request goes through one injected port, so the
// view layer never touches `window.orca` directly and the adapter is testable without a frame.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApi, loadGraphInput, REQUEST_TIMEOUT_MS } from '../src/host/api.mjs'

/** Recording frame stub: answers per worker handler name and records every host call. */
function frameStub(answers = {}) {
  const calls = []
  const values = {}
  return {
    calls,
    values,
    api: {
      host: {
        async call(method, params) {
          calls.push({ method, params })
          if (method === 'plugin.request') {
            // The stub keys worker answers by handler name, so the table is read with params.name
            const answer = answers[params.name]
            if (typeof answer === 'function') {
              return { output: answer(params.input) }
            }
            if (answer instanceof Error) {
              throw answer
            }
            return { output: answer ?? {} }
          }
          const host = answers[method]
          if (host instanceof Error) {
            throw host
          }
          return host ?? null
        }
      },
      on(event, handler) {
        calls.push({ method: 'on', params: { event } })
        return { dispose() {} }
      },
      storage: {
        async get(key) {
          return values[key]
        },
        async set(key, value) {
          values[key] = value
        }
      },
      settings: {
        async get() {
          return answers.settings ?? {}
        },
        async set(key, value) {
          values[key] = value
        }
      },
      locale: 'en'
    }
  }
}

test('TC-012-1 正常：request 逐个映射到 plugin.request，request 名与入参原样透传', async () => {
  const echo = (input) => ({ echoed: input })
  const frame = frameStub({
    'repos.scan': echo,
    'graph.load': echo,
    'workspace.readContext': { workspaceId: 'ws-1' }
  })
  const api = createApi(frame.api)
  assert.equal(REQUEST_TIMEOUT_MS, 120000, '请求超时取宿主上限（大仓历史读取可能较慢）')
  const context = await api.readContext()
  assert.deepEqual(context, { workspaceId: 'ws-1' })
  const repos = await api.request('repos.scan', { workspaceId: 'ws-1' })
  assert.deepEqual(repos, { echoed: { workspaceId: 'ws-1' } })
  assert.deepEqual(frame.calls[1], {
    method: 'plugin.request',
    params: { name: 'repos.scan', input: { workspaceId: 'ws-1' }, timeoutMs: REQUEST_TIMEOUT_MS }
  })
  const graph = await api.request('graph.load', { workspaceId: 'ws-1', repoKey: '', cursor: 0 })
  assert.equal(frame.calls[2].params.name, 'graph.load')
  assert.deepEqual(graph, { echoed: { workspaceId: 'ws-1', repoKey: '', cursor: 0 } })
})

test('TC-012-2 边界：worker 错误原样抛出（携带 code），订阅按事件名转发', async () => {
  const failure = Object.assign(new Error('boom'), { code: 'unavailable' })
  const frame = frameStub({ 'repos.scan': failure })
  const api = createApi(frame.api)
  await assert.rejects(() => api.request('repos.scan', { workspaceId: 'ws' }), (error) => {
    assert.equal(error.code, 'unavailable')
    return true
  })
  const seen = []
  const frameWithEvents = {
    ...frame.api,
    on(event, handler) {
      seen.push({ event })
      handler({ workspaceId: 'ws-1' })
      return { dispose() {} }
    }
  }
  const subscribed = createApi(frameWithEvents)
  const off = subscribed.onGitChanged((payload) => seen.push(payload))
  assert.deepEqual(seen[0], { event: 'workspace.gitChanged' })
  assert.deepEqual(seen[1], { workspaceId: 'ws-1' })
  off.dispose()
  const themeEvents = []
  const themed = createApi({
    ...frame.api,
    on(event, handler) {
      themeEvents.push({ event })
      handler({ colorScheme: 'light' })
      return { dispose() {} }
    }
  })
  themed.onTheme((payload) => themeEvents.push(payload))
  assert.deepEqual(themeEvents, [{ event: 'theme' }, { colorScheme: 'light' }])})

test('TC-012-3 异常：宿主缺少 git 能力时 ping 判定作废，由调用方进入 hostTooOld', async () => {
  const frame = frameStub({ ping: { ok: false } })
  const api = createApi(frame.api)
  const ping = await api.request('ping', { workspaceId: 'ws' })
  assert.deepEqual(ping, { ok: false })
})

test('TC-012 附带：loadGraphInput 只在非 all 分支与有效搜索时附带字段', () => {
  assert.deepEqual(loadGraphInput({ workspaceId: 'ws', repoKey: '', cursor: 0, limit: 50, branch: 'all' }), {
    workspaceId: 'ws',
    repoKey: '',
    cursor: 0,
    limit: 50
  })
  assert.deepEqual(
    loadGraphInput({
      workspaceId: 'ws',
      repoKey: 'sub',
      cursor: 100,
      limit: 50,
      branch: 'feat',
      search: { text: 'x', caseSensitive: true, fields: ['message'] }
    }),
    {
      workspaceId: 'ws',
      repoKey: 'sub',
      cursor: 100,
      limit: 50,
      refs: 'feat',
      search: { text: 'x', caseSensitive: true, fields: ['message'] }
    }
  )
})

test('TC-012 附带：storage 适配（get 缺省 null，set 写回）', async () => {
  const frame = frameStub({})
  const api = createApi(frame.api)
  assert.equal(await api.storageGet('layout.widthPreset'), null)
  await api.storageSet('layout.widthPreset', 'wide')
  assert.equal(frame.values['layout.widthPreset'], 'wide')
})

// ---- DP-20261130-05 (REQ-001): the workspace-switch event adapter ----

test('TC-208-1 正常：onWorkspaceChanged 订阅 workspace.changed 并原样转发载荷', () => {
  const events = []
  const payload = { context: { workspaceId: 'ws-1', branch: 'main', displayName: 'Main', terminals: [] } }
  const frame = {
    ...frameStub().api,
    on(event, handler) {
      events.push({ event })
      handler(payload)
      return { dispose() {} }
    }
  }
  const api = createApi(frame)
  const delivered = []
  api.onWorkspaceChanged((received) => delivered.push(received))
  assert.deepEqual(events[0], { event: 'workspace.changed' })
  assert.equal(delivered[0], payload, '载荷原样透传（同一对象引用）')
})

test('TC-208-2 边界：返回的订阅可 dispose 且不抛错', () => {
  let disposed = false
  const api = createApi({
    ...frameStub().api,
    on() {
      return {
        dispose() {
          disposed = true
        }
      }
    }
  })
  const subscription = api.onWorkspaceChanged(() => {})
  assert.equal(typeof subscription.dispose, 'function')
  assert.doesNotThrow(() => subscription.dispose())
  assert.equal(disposed, true)
})

test('TC-208-3 异常：帧 on 抛错时异常冒泡给调用方', () => {
  const api = createApi({
    ...frameStub().api,
    on() {
      throw new Error('unsupported event')
    }
  })
  assert.throws(() => api.onWorkspaceChanged(() => {}), /unsupported event/)
})
