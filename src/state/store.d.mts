// TS-side declarations for state/store.mjs (panel state reducer, REQ-008 / REQ-010 / REQ-011).

/** Persisted layout keys (storage-scope atoms in the components panel). */
export declare const PERSIST_KEYS: string[]

/** File-list data-plane state. */
export interface FilesState {
  status: 'idle' | 'loading' | 'error' | 'ready'
  files: Array<{ path: string; status: string; add: number | null; del: number | null; noStat?: boolean }>
  summary: { add: number; mod: number; del: number } | null
  error: string | null
}

/** Diff data-plane state (accumulated hunks + slice cursor). */
export interface DiffViewState {
  status: 'idle' | 'loading' | 'error' | 'ready'
  hunks: Array<{ header: string; lines: string[] }>
  hasMore: boolean
  cursor: number | null
  truncated: boolean
  error: string | null
}

/** Classified error state (hostTooOld carries no retry). */
export interface PanelError {
  kind: 'noContext' | 'hostTooOld' | 'hostUnavailable' | 'readFailed'
  detail: string
  retryable: boolean
}

/** One restored layout field set. */
export interface PersistedLayout {
  widthPreset: string
  colWidths: Record<string, number>
  upperCollapsed: boolean
  lowerCollapsed: boolean
  fileView: string
  laneTier: number
  visibleColumns: { changes: boolean }
}

/** Whole panel state. */
export interface PanelState {
  workspaceId: string | null
  repos: Array<{ key: string; name: string; relPath: string; branch: string | null; head: string | null; isSubmodule: boolean }>
  repoKey: string | null
  branchList: Array<{ name: string; sha: string; isHead: boolean; ahead: number | null; behind: number | null; worktree: string | null }>
  branchFilter: string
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
  nextCursor: number | null
  pageStart: number
  wip: {
    files: Array<{ path: string; staged: string | null; unstaged: string | null; untracked: boolean }>
    summary: { add: number; mod: number; del: number }
    branchInfo: { head: string | null; ahead: number | null; behind: number | null } | null
  } | null
  loading: boolean
  loadingMore: boolean
  error: PanelError | null
  search: string
  caseSensitive: boolean
  regexOn: boolean
  searchInvalid: boolean
  searchError: string
  selectedSha: string | null
  selectSeq: number
  highlightSha: string | null
  emphasizeLane: number | null
  expandedRefsSha: string | null
  revealedSha: string | null
  files: FilesState
  selectedFile: string | null
  diff: DiffViewState
  diffMode: 'side-by-side' | 'inline'
  collapsedDirs: Set<string>
  prefWarning: string | null
  widthPreset: string
  colWidths: Record<string, number>
  upperCollapsed: boolean
  lowerCollapsed: boolean
  fileView: 'tree' | 'list'
  laneTier: number
  /** Change-column visibility (persisted; default hides the changes column). */
  visibleColumns: { changes: boolean }
  theme: 'light' | 'dark'
}

/** Any reducer action. */
export type PanelAction = ({ type: string } & Record<string, any>)

export declare function initialPanelState(persisted?: Partial<PersistedLayout> & { theme?: 'light' | 'dark' }): PanelState

export declare function reduce(state: PanelState, action: PanelAction): PanelState

export declare function restorePanelState(values: Record<string, unknown>): PersistedLayout
