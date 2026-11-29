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


