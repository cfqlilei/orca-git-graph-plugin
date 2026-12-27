// TS-side declarations for logic/window.mjs (window model over graph.load blocks).

import type { LaneCommit } from './lane-layout.mjs'

/** Raw rows one graph.load block consumes (mirrors the host GIT_HISTORY_MAX_LIMIT). */
export declare const BLOCK_ROWS: 200

/** Raw-row ceiling of one window (cursor span, never visible rows). */
export declare const CAP_ROWS: 1000

/** One loaded block: visible rows plus the raw cursor span they were cut from. */
export interface WindowBlock {
  /** Raw cursor of the block's first row. */
  start: number
  /** Raw rows the block consumed. */
  raw: number
  /** Visible rows after the search filter. */
  commits: LaneCommit[]
  branches: import('../state/store.mjs').PanelState['branchList']
}

export declare function windowStartOf(blocks: WindowBlock[]): number
export declare function windowEndOf(blocks: WindowBlock[]): number
export declare function spanOf(blocks: WindowBlock[]): number
export declare function nextAppendCursor(blocks: WindowBlock[]): number
export declare function nextPrependCursor(blocks: WindowBlock[]): number
export declare function canPrepend(blocks: WindowBlock[]): boolean

export declare function appendBlock(
  blocks: WindowBlock[],
  block: WindowBlock
): { blocks: WindowBlock[]; dropped: LaneCommit[][] }

export declare function prependBlock(
  blocks: WindowBlock[],
  block: WindowBlock
): { blocks: WindowBlock[]; dropped: LaneCommit[][] }
