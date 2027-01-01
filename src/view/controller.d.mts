// TS-side declarations for view/controller.mjs (panel data plane, P4/P5).
import type { WorkspaceContext } from '../host/api.mjs'

/** Controller ports (injected for the tests; index.tsx binds the real frame). */
export interface ControllerPorts {
  api: {
    request(name: string, input: Record<string, unknown>): Promise<any>
    readContext(): Promise<WorkspaceContext | null>
    onGitChanged(handler: (payload: { workspaceId?: string; repoId?: string }) => void): { dispose(): void }
    onWorkspaceChanged(handler: (payload: { context: WorkspaceContext | null }) => void): { dispose(): void }
    onTheme(handler: (payload: { colorScheme: 'light' | 'dark' }) => void): { dispose(): void }
    storageGet(key: string): Promise<any>
    storageSet(key: string, value: unknown): Promise<void>
    settingsGet(): Promise<Record<string, unknown>>
    settingsSet(key: string, value: unknown): Promise<void>
    locale(): string
  }
  getState(): import('../state/store.mjs').PanelState
  dispatch(action: import('../state/store.mjs').PanelAction): void
  locale(): string
  timers?: { setTimeout: (fn: () => void, ms: number) => any; clearTimeout: (handle: any) => void }
  gitChangedDebounceMs?: number
  /** Post-write git-change suppression window override (ms); the default is GIT_CHANGED_SUPPRESS_MS. */
  gitChangedSuppressMs?: number
}

/** Outcome of one write action: the dialog keeps itself open and shows the host reason on failure. */
export interface ActionOutcome {
  ok: boolean
  /** Localized/plain failure reason; '' when there is nothing to show (rejected no-op). */
  error: string
}

/** Outcome of the read-only branch-switch precheck: reason is '' when there is nothing to show. */
export interface SwitchPrecheckOutcome {
  ok: boolean
  reason: string
}

export interface PickerRequest {
  offset: number
  limit: number
  query: string
  selected?: string
  revision?: string
}

interface PickerPage {
  total: number
  offset: number
  revision: string
}

/** Controller actions the view layer binds to. */
export interface PanelController {
  loadAll(): Promise<void>
  selectProject(projectId: string): Promise<void>
  selectTarget(workspaceId: string, repoKey?: string): Promise<void>
  loadGroupedRepos(request: PickerRequest): Promise<PickerPage & { items: import('./SearchSelect').SearchSelectOption[] }>
  loadRepoPage(request: PickerRequest): Promise<PickerPage & { repos: import('../protocol').RepoInfo[] }>
  loadBranchPage(request: PickerRequest): Promise<PickerPage & { branches: import('../state/store.mjs').PanelState['branchList'] }>
  switchRepo(key: string, repo: import('../protocol').RepoInfo): Promise<void>
  switchBranch(branch: string): Promise<void>
  /** Scroll near the bottom: append one older block (guard: idle direction and remaining history). */
  loadOlderBlock(): Promise<void>
  /** Scroll near the top: prepend one newer block (guard: idle direction and windowStart > 0). */
  loadNewerBlock(): Promise<void>
  searchInput(value: string): void
  restoreLayout(): Promise<import('../state/store.mjs').PersistedLayout>
  selectRow(sha: string): Promise<void>
  rowPress(sha: string): Promise<void>
  shaPress(sha: string): Promise<void>
  toggleRefsExpand(sha: string): void
  fetchRepo(): Promise<ActionOutcome>
  /** Pull the workspace root repository's current branch (busy-gated). */
  pullRepo(): Promise<ActionOutcome>
  /** Create a branch at one commit (full SHA); the name dialog shows the outcome. */
  createBranchAt(name: string, startPoint: string): Promise<ActionOutcome>
  /** Check out one existing local branch; the name dialog shows the outcome. */
  switchBranchTo(name: string): Promise<ActionOutcome>
  /** Read-only workspace-clean precheck before switching to one local branch (no write gate). */
  checkBranchSwitch(name: string): Promise<SwitchPrecheckOutcome>
  /** Stage one path set (a file, a directory's files or a whole change group). */
  stagePaths(paths: string[]): Promise<ActionOutcome>
  /** Unstage one path set (a file, a directory's files or a whole change group). */
  unstagePaths(paths: string[]): Promise<ActionOutcome>
  /** Discard one working-tree file's changes (the confirm dialog settles before calling). */
  discardFile(path: string): Promise<ActionOutcome>
  /** Commit the WIP rows (auto-stages every changed path when the index is empty; busy-gated). */
  commitStaged(text: string): Promise<{ ok: boolean; sha: string | null; error: string }>
  /** Generate one commit message (single flight; never takes the write gate). */
  generateCommitMessage(): Promise<{ ok: boolean; message: string; error: string }>
  /** Copy feedback line (the existing copied/copy-failed copy). */
  notifyCopy(ok: boolean): void
  /** Close the action result line. */
  dismissActionNotice(): void
  colFitPress(colId: string): void
  fitColumn(colId: string): void
  /** Close the Bot diff preview without clearing the selected row. */
  closePreview(): void
  /** Open the file diff for the current target. */
  openFileDiff(sha: string, path: string, staged: boolean, area?: 'staged' | 'unstaged' | 'untracked'): Promise<void>
  retryFiles(): Promise<void>
  toggleDir(path: string): void
  setColWidth(colId: string, width: number | null): Promise<void>
  toggleUpperCollapsed(): Promise<void>
  toggleLowerCollapsed(): Promise<void>
  setFileView(view: 'tree' | 'list'): Promise<void>
  /** Commit one region splitter release/step: dispatch the share, then persist layout.regionSplit. */
  setRegionSplit(share: number): Promise<void>
  moveColumn(from: import('../state/store.mjs').MovableColumn, to: import('../state/store.mjs').MovableColumn): Promise<void>
  toggleColumn(colId: import('../state/store.mjs').ToggleColumn): Promise<void>
  /** Dismiss the full-SHA notice (no-op when none is shown). */
  dismissShaReveal(): void
  onGitChanged(payload: { workspaceId?: string; repoId?: string }): void
  /** Workspace switch event: reset the session and follow the new focused workspace. */
  onWorkspaceChanged(payload: { context?: WorkspaceContext | null }): void
  setTheme(colorScheme: 'light' | 'dark'): void
  dispose(): void
}

export declare const SEARCH_DEBOUNCE_MS: number
export declare const GIT_CHANGED_DEBOUNCE_MS: number
export declare const GIT_CHANGED_SUPPRESS_MS: number

export declare function createController(ports: ControllerPorts): PanelController
