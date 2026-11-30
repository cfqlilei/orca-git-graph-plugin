// CMP-011 RefsCell: primary badge (pre-truncated by the width budget), '+N' counter, worktree
// marker and ahead/behind text — the order the components panel settled on (REQ-004 / REQ-006).
import type { RefEntry } from '../logic/refs-cell.mjs'

/** RefsCell props. */
export interface RefsCellProps {
  /** WIP virtual row (shows the WIP badge instead of a primary ref). */
  isWip: boolean
  /** Primary badge entry (null when the row carries no refs). */
  primary: RefEntry | null
  /** Display label of the primary badge (already truncated by the caller's budget). */
  primaryLabel: string
  /** Extra ref count (the '+N' counter). */
  extra: number
  /** Worktree root path checking out one of this row's branches (null when none). */
  worktree: string | null
  /** Ahead/behind display text ('' when neither side has a count). */
  aheadBehind: string
  /** Localized strings (resolved once by the panel). */
  wipBadge: string
  refsMoreLabel: string
  worktreeLabel: string
  /** Ref badge press: select the row and load its files, the same as the message press. */
  onBadgePress: () => void
  /** '+N' press (expand/collapse the full ref list). */
  onMorePress: () => void
  /** Worktree marker press (highlight the row and its lane). */
  onWorktreePress: () => void
}

/**
 * Refs cell: primary badge → '+N' → worktree icon → ahead/behind (REQ-004 order).
 */
export function RefsCell(props: RefsCellProps) {
  return (
    <span className="refs-cell">
      {props.isWip ? <span className="badge badge-warning">{props.wipBadge}</span> : null}
      {props.primary !== null ? (
        <button type="button" className={`badge badge-${props.primary.tone}`} title={props.primary.label} onClick={props.onBadgePress}>
          {props.primaryLabel}
        </button>
      ) : null}
      {props.extra > 0 ? (
        <button type="button" className="badge badge-more" title={props.refsMoreLabel} onClick={props.onMorePress}>
          +{props.extra}
        </button>
      ) : null}
      {props.worktree !== null ? (
        <button type="button" className="icon-button" title={props.worktree} aria-label={props.worktreeLabel} onClick={props.onWorktreePress}>
          ▤
        </button>
      ) : null}
      {props.aheadBehind !== '' ? <span className="ahead-behind">{props.aheadBehind}</span> : null}
    </span>
  )
}
