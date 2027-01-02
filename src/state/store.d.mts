// TS-side declarations for state/store.mjs (panel state reducer, REQ-008 / REQ-010 / REQ-011).
import type { WipFileRow } from '../logic/change-groups.mjs'
import type { LaneSeed } from '../logic/lane-layout.mjs'
import type { WindowBlock } from '../logic/window.mjs'

/** Persisted layout keys (storage-scope atoms in the components panel). */
export declare const PERSIST_KEYS: string[]

/** File-list data-plane state. */
export interface FilesState {
  status: 'idle' | 'loading' | 'error' | 'ready'
  files: Array<{
    path: string
    status: string
    add: number | null
    del: number | null
    noStat?: boolean
    /** WIP rows only: the change side the row belongs to (absent on commit rows). */
    area?: 'staged' | 'unstaged' | 'untracked'
    /** WIP rows only: the host reported a merge conflict for this path. */
    conflicted?: boolean
    staged?: boolean
  }>
  summary: { add: number; mod: number; del: number } | null
  error: string | null
}

/** Classified error state (hostTooOld carries no retry). */
export interface PanelError {
  kind: 'noContext' | 'hostTooOld' | 'hostUnavailable' | 'readFailed'
  detail: string
  retryable: boolean
}

export type ToggleColumn = 'author' | 'datetime' | 'sha' | 'changes'
export type MovableColumn = 'message' | ToggleColumn
export declare const TOGGLEABLE_COLUMNS: readonly ToggleColumn[]

/** One restored layout field set. */
export interface PersistedLayout {
  colWidths: Record<string, number>
  upperCollapsed: boolean
  lowerCollapsed: boolean
  fileView: string
  visibleColumns: Record<ToggleColumn, boolean>
  columnOrder: MovableColumn[]
  /** Lower region's share of the two stacked regions (DP-20261209-02; default 0.25). */
  regionShare: number
}

/** Whole panel state. */
export interface PanelState {
  /** Focus stays on the home page while workspaceId identifies the Git target. */
  bot: null | {
    focus: string
    botId: string
    defaultProjectId: string | null
    boundWorkspaceId: string | null
    targets: Array<{ projectId: string; projectName: string; workspaceId: string; gitId: string; repoName: string; displayName: string; branch: string; isMainWorktree: boolean }>
  }
  workspaceId: string | null
  /** Focused workspace is a folder (never a git repository): the panel shows the not-a-git empty state.
   *  A folder project workspace reaches the frame without an id, so this state's workspaceId is null. */
  folderWorkspace: boolean
  /** Absolute path of the focused workspace (footer first row); null until the host answers. */
  workspacePath: string | null
  /** Selected repository's remote address (origin first); null when none or unreadable. */
  remoteUrl: string | null
  /** Repository key the remoteUrl belongs to (null before the first remote read). */
  remoteRepoKey: string | null
  repos: import('../protocol').RepoInfo[]
  repoKey: string | null
  branchList: Array<{ name: string; sha: string; isHead: boolean; pushed: boolean; worktree: boolean }>
  upstreamSha: string | null
  branchFilter: string
  mainlineReveal: { sha: string } | null
  commits: Array<{
    sha: string
    parents: string[]
    refs: string[]
    message: string
    author: string
    email: string
    date: string
    /** Per-commit line statistics; null when the host page carries none. */
    statistics: { files: number; insertions: number; deletions: number } | null
  }>
  /** Window blocks in newest→oldest order (raw cursor spans keep the window edges exact). */
  blocks: WindowBlock[]
  /** Window prefix layout seed after a top clip; null while the window starts at the newest row. */
  windowSeed: LaneSeed | null
  /** Whether rows older than the window still exist (last response carried a next cursor). */
  hasMoreOlder: boolean
  /** Kind of the block load in flight ('older' | 'newer' | 'statistics'); null while idle. */
  loadingKind: 'older' | 'newer' | 'statistics' | null
  wip: {
    files: WipFileRow[]
    lineStats: { insertions: number; deletions: number } | null
    summary: { add: number; mod: number; del: number }
  } | null
  loading: boolean
  error: PanelError | null
  /** One repository/branch write action in flight (the menu and toolbar disable their write entries). */
  actionBusy: boolean
  /** Whether the host offers the Git write surface; false until ping answers. */
  writeSupported: boolean
  fetchRepositorySupported: boolean
  /** Whether the host offers the Git staging surface (file actions); false until ping answers. */
  stageSupported: boolean
  /** Whether the host offers the Git commit surface (commit box); false until ping answers. */
  commitSupported: boolean
  /** Transient result line of the last write/copy action; null while none is shown. */
  actionNotice: { tone: 'accent' | 'danger'; text: string } | null
  search: string
  selectedSha: string | null
  selectSeq: number
  expandedRefsSha: string | null
  revealedSha: string | null
  files: FilesState
  selectedFile: string | null
  /** Last failed "open diff in the editor" reason (one line, replaced by the next click). */
  openError: string | null
  /** Bot Keep only the selected Bot file diff. */
  preview: null | { path: string; kind: 'binary' } | { path: string; kind: 'text'; patch: string; truncated: boolean }
  collapsedDirs: Set<string>
  prefWarning: string | null
  colWidths: Record<string, number>
  upperCollapsed: boolean
  lowerCollapsed: boolean
  fileView: 'tree' | 'list'
  visibleColumns: Record<ToggleColumn, boolean>
  columnOrder: MovableColumn[]
  /** Lower region's share of the two stacked regions (persisted; default 0.25 = the old 3:1). */
  regionShare: number
  theme: 'light' | 'dark'
}

/** Any reducer action. */
export type PanelAction = ({ type: string } & Record<string, any>)

export declare function initialPanelState(persisted?: Partial<PersistedLayout> & { theme?: 'light' | 'dark' }): PanelState

export declare function reduce(state: PanelState, action: PanelAction): PanelState

export declare function restorePanelState(values: Record<string, unknown>): PersistedLayout
