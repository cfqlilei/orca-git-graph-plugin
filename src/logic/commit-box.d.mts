// TS-side declarations for logic/commit-box.mjs (WIP commit-box rules, DP-20261208-02).

/** Commit-box inputs: WIP row counts, the message text, the write gate and the host capability. */
export interface CommitBoxInput {
  stagedCount: number
  changesCount: number
  text: string
  busy: boolean
  commitSupported: boolean
  /** Whether the host message generation is in flight (never blocks the submit button). */
  generating?: boolean
}

/** Commit-box render state. */
export interface CommitBoxState {
  /** Whether the box renders (the caller guarantees the WIP selection). */
  visible: boolean
  /** Whether the submit button accepts a click. */
  canCommit: boolean
  /** Whether a commit must stage every changed path first (empty index, changed rows). */
  needsStageFirst: boolean
}

export declare function commitBoxOf(input: CommitBoxInput): CommitBoxState

export declare function commitMessageRows(text: string): number
