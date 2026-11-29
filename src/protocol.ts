// Panel ↔ worker type contract, shared by both sides (declaration-merged into the 'orca'
// module, following the hello-worker-panel pattern). Request/response fields: plan §6.5.
export {}

/** One repository row (repos.scan output; the host scans the workspace and reports root-relative rows). */
export interface RepoInfo {
  /** Repository unique key: its path relative to the workspace root ('' for the root repository). */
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
  /** Changed file count; null when the host page carries no statistics (no made-up zero). */
  files: number | null
  /** Total added lines; null when unknown. */
  add: number | null
  /** Total modified lines; null when unknown. */
  mod: number | null
  /** Total deleted lines; null when unknown. */
  del: number | null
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
    /** Capability probe: ok=false when this Orca lacks the read-only git host methods (TC-007). */
    'ping': { input: { workspaceId: string }; output: { ok: boolean } }
    /** Repository scan: the git repositories the host finds inside the workspace (root included). */
    'repos.scan': { input: { workspaceId: string }; output: { repos: RepoInfo[]; revision: string } }
    /** Branch and tag list (with ahead/behind and the branch→worktree mapping). */
    'branches.list': {
      input: { workspaceId: string; repoKey: string }
      output: {
        branches: Array<{ name: string; sha: string; isHead: boolean; ahead: number | null; behind: number | null; worktree: string | null }>
        tags: Array<{ name: string; sha: string }>
      }
    }
    /** Commit graph paged loading. */
    'graph.load': {
      input: {
        workspaceId: string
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
    /** Commit file list (sha 'WIP' takes the working-tree status; its rows carry no line stats). */
    'commit.files': {
      input: { workspaceId: string; repoKey: string; sha: string }
      output: {
        /** status is the first letter of the raw --name-status value: A/M/D/T; renames carry the
         * similarity (e.g. R100), copies are C. */
        files: Array<{ path: string; status: string; add: number | null; del: number | null }>
        summary: { add: number; mod: number; del: number }
      }
    }
    /** Hunk slices of a commit/working-tree single-file diff. */
    'commit.diff': {
      input: { workspaceId: string; repoKey: string; sha: string; path: string; cursor?: number }
      output: { hunks: DiffHunk[]; hasMore: boolean; cursor: number | null; truncated: boolean }
    }
    /** Working-tree status (rows from the host status, merged per path). */
    'wip.status': {
      input: { workspaceId: string; repoKey: string }
      output: {
        files: Array<{ path: string; staged: string | null; unstaged: string | null; untracked: boolean }>
        summary: { add: number; mod: number; del: number }
        branchInfo: { head: string | null; ahead: number | null; behind: number | null } | null
      }
    }
  }
}
