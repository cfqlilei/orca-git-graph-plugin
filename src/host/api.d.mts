// TS-side declarations for host/api.mjs (frame API adapter, REQ-015).

/** Frame API surface the adapter needs (`window.orca`). */
export interface FramePort {
  call(method: string, params?: Record<string, unknown>): Promise<any>
  has?(method: string): boolean
  on?(event: string, handler: (payload: any) => void): { dispose(): void }
  locale?: string
}

/** Adapter methods used by the view layer. */
export interface PanelApi {
  request(name: string, input: Record<string, unknown>): Promise<any>
  readContext(): Promise<{ workspaceId?: string } | null>
  reposScan(workspaceId: string): Promise<any>
  branchesList(workspaceId: string, repoKey: string): Promise<any>
  loadGraph(input: Record<string, unknown>): Promise<any>
  wipStatus(workspaceId: string, repoKey: string): Promise<any>
  ping(workspaceId: string): Promise<{ ok: boolean }>
  commitFiles(workspaceId: string, repoKey: string, sha: string): Promise<any>
  commitDiff(workspaceId: string, repoKey: string, sha: string, path: string, cursor?: number): Promise<any>
  onGitChanged(handler: (payload: { workspaceId?: string; repoId?: string }) => void): { dispose(): void }
  onTheme(handler: (payload: { colorScheme: 'light' | 'dark' }) => void): { dispose(): void }
  storageGet(key: string): Promise<any>
  storageSet(key: string, value: unknown): Promise<void>
  settingsGet(): Promise<Record<string, unknown>>
  settingsSet(key: string, value: unknown): Promise<void>
  locale(): string
}

export declare const REQUEST_TIMEOUT_MS: number

export declare function createApi(frame: FramePort): PanelApi

export declare function loadGraphInput(params: {
  workspaceId: string
  repoKey: string
  cursor: number
  limit: number
  branch: string
  search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> }
}): Record<string, unknown>
