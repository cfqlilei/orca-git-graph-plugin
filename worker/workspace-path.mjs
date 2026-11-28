// workspaceId → workspace.list match → worktree root path (plan §6.3.3, F-20).
// Pure logic module: depends only on the injected orca host object, easy to test.

/**
 * Resolve the worktree root path for a workspaceId.
 * The panel gets the workspaceId via workspace.readContext; this module calls
 * workspace.list on the worker side (WORKER_ONLY, needs workspace:read) and matches by exact id for the path.
 * @param {{ host: { call(method: string, params?: unknown): Promise<unknown> } }} orca worker host API
 * @param {string} workspaceId the workspaceId returned by workspace.readContext
 * @returns {Promise<string>} worktree root path (host-side path; the local path for local repositories)
 * @throws throws when no row matches the workspaceId (no fallback, no path guessing)
 */
export async function resolveWorkspacePath(orca, workspaceId) {
  const result = await orca.host.call('workspace.list')
  const workspaces = result && typeof result === 'object' && Array.isArray(result.workspaces) ? result.workspaces : null
  if (!workspaces) {
    throw new Error(`workspace.list failed: cannot read the workspace list (workspaceId=${workspaceId})`)
  }
  const row = workspaces.find((w) => w && w.id === workspaceId)
  if (!row) {
    throw new Error(`workspace.list has no workspace with id=${workspaceId}`)
  }
  return row.path
}
