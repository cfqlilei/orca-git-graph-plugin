// workspaceId → workspace.list 匹配 → 工作树根路径（方案 §6.3.3，F-20）。
// 纯逻辑模块：只依赖注入的 orca 宿主对象，便于测试。

/**
 * 解析 workspaceId 对应的工作树根路径。
 * 面板经 workspace.readContext 拿到 workspaceId；本模块在 worker 侧调
 * workspace.list（WORKER_ONLY，需 workspace:read 能力）按 id 精确匹配取 path。
 * @param {{ host: { call(method: string, params?: unknown): Promise<unknown> } }} orca worker 宿主 API
 * @param {string} workspaceId workspace.readContext 返回的 workspaceId
 * @returns {Promise<string>} 工作树根路径（宿主侧路径，本机仓库场景即本机路径）
 * @throws workspaceId 无命中行时抛错（不兜底、不猜路径）
 */
export async function resolveWorkspacePath(orca, workspaceId) {
  const result = await orca.host.call('workspace.list')
  const workspaces = result && typeof result === 'object' && Array.isArray(result.workspaces) ? result.workspaces : null
  if (!workspaces) {
    throw new Error(`workspace.list 返回异常：无法读取工作区列表（workspaceId=${workspaceId}）`)
  }
  const row = workspaces.find((w) => w && w.id === workspaceId)
  if (!row) {
    throw new Error(`workspace.list 中不存在 id=${workspaceId} 的工作区`)
  }
  return row.path
}
