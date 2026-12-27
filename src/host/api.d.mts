// TS-side declarations for host/api.mjs (frame API adapter, REQ-015).

/** Frame API surface the adapter needs (`window.orca`). */
export interface FramePort {
  host: { call(method: string, params?: Record<string, unknown>): Promise<any> }
  on(event: string, handler: (payload: any) => void): { dispose(): void }
  storage: { get(key: string): Promise<any>; set(key: string, value: unknown): Promise<void> }
  settings: { get(): Promise<Record<string, unknown>>; set(key: string, value: unknown): Promise<void> }
  locale?: string
}

/** What `workspace.readContext` answers and `workspace.changed` carries (frame projection). */
export interface WorkspaceContext {
  /** `identity:` or `folder:` id; absent for a workspace the host cannot name to frames. */
  workspaceId?: string
  branch: string
  displayName: string
  terminals: Array<{ id: string; title?: string }>
}

/** Adapter methods used by the view layer. */
export interface PanelApi {
  request(name: string, input: Record<string, unknown>): Promise<any>
  readContext(): Promise<WorkspaceContext | null>
  onGitChanged(handler: (payload: { workspaceId?: string; repoId?: string }) => void): { dispose(): void }
  /** Subscribe to focused-workspace switches (the host replays the current context on subscribe). */
  onWorkspaceChanged(handler: (payload: { context: WorkspaceContext | null }) => void): { dispose(): void }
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
  branch?: string
  includeStatistics?: boolean
  search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> }
}): Record<string, unknown>
