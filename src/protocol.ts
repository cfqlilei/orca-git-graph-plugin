// Panel ↔ worker type contract, shared by both sides (declaration-merged into the 'orca'
// module, following the hello-worker-panel pattern). Request/response fields: plan §6.5.
export {}

/** One repository row (repos.scan output; pure file discovery, no git subprocess aggregation). */
export interface RepoInfo {
  /** Repository unique key: the real path of the worktree. */
  key: string
  /** Directory name. */
  name: string
  /** Path relative to the workspace root ('/' separator). */
  relPath: string
  /** Current branch name; null for detached HEAD. */
  branch: string | null
  /** HEAD commit sha; null for an empty repository. */
  head: string | null
  /** Whether it is a submodule (.git is a gitfile into the parent's .git/modules/). */
  isSubmodule: boolean
}

/** Commit row (graph.load output; lanes are computed by pure panel-side functions, not shipped). */
export interface CommitRow {
  sha: string
  /** Parent commit shas (in git log order). */
  parents: string[]
  /** Refs pointing at the commit (branch/tag/HEAD decorations). */
  refs: string[]
  /** Commit title (subject). */
  message: string
  author: string
  email: string
  /** Strict ISO timestamp. */
  date: string
  /** Changed file count. */
  files: number
  /** Total added lines. */
  add: number
  /** Total modified lines (numstat files carrying both additions and deletions count as modified). */
  mod: number
  /** Total deleted lines. */
  del: number
}

/** Hunk slice (commit.diff output row). */
export interface DiffHunk {
  /** @@ header (with old/new start lines and counts). */
  header: string
  /** Hunk body lines (with +/-/ prefixes). */
  lines: string[]
}

declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginRequests {
    /** Channel liveness probe: resolves the workspace root for the workspaceId and echoes it back. */
    'ping': { input: { workspaceId: string }; output: { ok: boolean; rootPath: string } }
    /** Repository scan: workspace root + git repository discovery in subdirectories of depth 1~3. */
    'repos.scan': { input: { workspaceId: string }; output: { repos: RepoInfo[]; revision: string } }
    /** Branch and tag list (with ahead/behind and the branch→worktree mapping). */
    'branches.list': {
      input: { repoKey: string }
      output: {
        branches: Array<{ name: string; sha: string; isHead: boolean; ahead: number | null; behind: number | null; worktree: string | null }>
        tags: Array<{ name: string; sha: string }>
      }
    }
    /** Commit graph paged loading. */
    'graph.load': {
      input: {
        repoKey: string
        /** refs restriction: 'all' (default) / 'current' / a branch name or rev. */
        refs?: string
        cursor?: number
        limit?: number
        /** Search: message/author fields map to --grep/--author. */
        search?: { text: string; caseSensitive?: boolean; fields?: Array<'message' | 'author'> }
      }
      output: { commits: CommitRow[]; nextCursor: number | null; revision: string | null }
    }
    /** Commit file list (sha 'WIP' takes the working-tree changes against HEAD). */
    'commit.files': {
      input: { repoKey: string; sha: string }
      output: {
        /** status is the first letter of the raw --name-status value: A/M/D/T; renames carry the
         * similarity (e.g. R100), copies are C. */
        files: Array<{ path: string; status: string; add: number | null; del: number | null }>
        summary: { add: number; mod: number; del: number }
      }
    }
    /** Hunk slices of a commit/working-tree single-file diff. */
    'commit.diff': {
      input: { repoKey: string; sha: string; path: string; cursor?: number }
      output: { hunks: DiffHunk[]; hasMore: boolean; cursor: number | null; truncated: boolean }
    }
    /** Working-tree status (porcelain v2 parsing). */
    'wip.status': {
      input: { repoKey: string }
      output: {
        files: Array<{ path: string; staged: string | null; unstaged: string | null; untracked: boolean }>
        summary: { add: number; mod: number; del: number }
        branchInfo: { head: string | null; ahead: number | null; behind: number | null } | null
      }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginPanelEvents {
    /** Pushed after the worker-side .git watcher debounces: the repository changed, the panel
     * reloads the current page. */
    'graph.changed': { repoKey: string; revision: string }
  }
}
