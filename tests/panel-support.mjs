// Panel e2e shared support: plugin.request → the real worker module (worker/main.mjs) over a host
// git fixture (tests/host-fixture.mjs). The worker itself runs no git and watches no files since
// P4, so answers come from the fixture host exactly as they would from Orca.
// Referenced only by *.test.tsx (transpiled by orca plugin test); holds no cases itself and does
// not depend on 'orca/testing'.
import activate from '../worker/main.mjs'
import { createGitBackedHost } from './host-fixture.mjs'

/**
 * Build a real worker route rooted at one fixture repository.
 * @param {string} workspaceRoot fixture workspace root
 * @returns {{calls: Array<{name: string, input: unknown}>, handler: (name: string, input: unknown) => Promise<unknown>,
 *   hostCalls: Array<{method: string, params: unknown}>}}
 */
export function createWorkerRouter(workspaceRoot) {
  const calls = []
  const gitHost = createGitBackedHost(workspaceRoot)
  const handlers = new Map()
  activate({
    panels: {
      handle: (name, handler) => {
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      },
      post: () => undefined
    },
    events: { on: () => ({ dispose: () => undefined }) },
    host: gitHost.host,
    log: () => undefined
  })
  return {
    calls,
    /** The host git methods the worker called, in order. */
    hostCalls: gitHost.calls,
    handler: async (name, input) => {
      calls.push({ name, input })
      const handler = handlers.get(name)
      if (!handler) {
        throw new Error(`测试未路由的请求：${name}`)
      }
      return handler(input, { panel: { id: 'p' }, signal: undefined })
    }
  }
}
