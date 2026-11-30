// Host call adapter (REQ-015, plan §6.2.3 CMP-009 / 6.3.3): one injection point between the view
// layer and `window.orca`, so the frame API is never touched directly. Every worker request goes
// through `plugin.request` (the worker protocol is unchanged); layout memory goes through
// `storage.get/set` with the same keys the components panel persisted.

/** Request timeout (ms): the host caps plugin.request at 120 s; large histories need the ceiling. */
export const REQUEST_TIMEOUT_MS = 120000

/**
 * Build the panel's host adapter over a frame API object (`window.orca`, or a test stub).
 * @param {{call: (method: string, params?: object) => Promise<any>, has?: (method: string) => boolean, on?: Function}} frame
 * @returns {object} adapter methods used by the view layer
 */
export function createApi(frame) {
  // The frame API is frozen, so its facades (storage/settings) are bound wrappers the shell made;
  // they ride as-is. Host calls go through host.call, which the frame API also exposes directly.
  const call = (method, params) => frame.host.call(method, params)
  /**
   * One worker request through the host bridge.
   * @param {string} name worker handler name
   * @param {object} input handler input (JSON)
   */
  async function request(name, input) {
    const answer = await call('plugin.request', { name, input, timeoutMs: REQUEST_TIMEOUT_MS })
    return answer.output
  }
  return {
    request,
    /** Focused workspace context (null when no workspace is focused). */
    readContext() {
      return call('workspace.readContext')
    },
    /**
     * Subscribe to the host's git-change event (workspace.gitChanged since host API 1.11). The
     * event may predate this plugin's typed event set, so it is subscribed by name; a host
     * without it simply never fires and the toolbar refresh stays the manual path.
     * @param {(payload: {workspaceId?: string, repoId?: string}) => void} handler
     * @returns {{dispose: () => void}}
     */
    onGitChanged(handler) {
      return frame.on('workspace.gitChanged', handler)
    },
    /**
     * Subscribe to focused-workspace switches (`workspace.changed`). The frame's own `on` submits
     * the host-side subscription and the host replays the current context once, so the
     * controller's signature dedupe must absorb that replay.
     * @param {(payload: {context: object|null}) => void} handler
     * @returns {{dispose: () => void}}
     */
    onWorkspaceChanged(handler) {
      return frame.on('workspace.changed', handler)
    },
    /** Subscribe to theme switches (light/dark). */
    onTheme(handler) {
      return frame.on('theme', handler)
    },
    /** Read one persisted storage key (null when absent). */
    async storageGet(key) {
      const value = await frame.storage.get(key)
      return value === undefined ? null : value
    },
    /** Write one persisted storage key. */
    async storageSet(key, value) {
      await frame.storage.set(key, value)
    },
    /** Read the user-level settings (declared in contributes.settings). */
    async settingsGet() {
      return frame.settings.get()
    },
    /** Write one user-level setting. */
    async settingsSet(key, value) {
      await frame.settings.set(key, value)
    },
    /** Current Orca UI language (BCP-47). */
    locale() {
      return frame.locale ?? 'en'
    }
  }
}

/**
 * graph.load input assembly: the branch anchor rides as `refs` only off the 'all' scope, the
 * search parameter only when the caller compiled a valid one, and the statistics request only
 * when the changes column is visible (the worker treats any other value as not asked).
 * @param {{workspaceId: string, repoKey: string, cursor: number, limit: number, branch: string,
 *   includeStatistics?: boolean,
 *   search?: {text: string, caseSensitive: boolean, fields: Array<'message' | 'author'>}}} params
 * @returns {object} graph.load input
 */
export function loadGraphInput(params) {
  const input = {
    workspaceId: params.workspaceId,
    repoKey: params.repoKey,
    cursor: params.cursor,
    limit: params.limit
  }
  if (params.branch !== 'all') {
    input.refs = params.branch
  }
  if (params.includeStatistics === true) {
    input.includeStatistics = true
  }
  if (params.search !== undefined) {
    input.search = params.search
  }
  return input
}
