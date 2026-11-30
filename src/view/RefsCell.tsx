// CMP-011 RefsCell: the primary ref badge and the '+N' counter — the cell the components panel
// settled on after the worktree marker and the ahead/behind text were removed (REQ-001 / REQ-002).
import type { RefEntry } from '../logic/refs-cell.mjs'

/** RefsCell props. */
export interface RefsCellProps {
  /** WIP virtual row (shows the WIP badge next to the current branch badge). */
  isWip: boolean
  /** Primary badge entry (null when the row carries no refs). */
  primary: RefEntry | null
  /** Extra ref count (the '+N' counter). */
  extra: number
  /** Localized strings (resolved once by the panel). */
  wipBadge: string
  refsMoreLabel: string
  /** Ref badge press: select the row and load its files, the same as the message press. */
  onBadgePress: () => void
  /** '+N' press (expand/collapse the full ref list). */
  onMorePress: () => void
}

/**
 * Refs cell: WIP badge → primary badge → '+N'. The badge text is never pre-truncated: the cell
 * flexes the primary badge and CSS ellipsizes what does not fit (REQ-006).
 */
export function RefsCell(props: RefsCellProps) {
  return (
    <span className="refs-cell">
      {props.isWip ? <span className="badge badge-warning">{props.wipBadge}</span> : null}
      {props.primary !== null ? (
        <button
          type="button"
          className={`badge badge-primary badge-${props.primary.tone}`}
          title={props.primary.label}
          onClick={props.onBadgePress}
        >
          {props.primary.label}
        </button>
      ) : null}
      {props.extra > 0 ? (
        <button type="button" className="badge badge-more" title={props.refsMoreLabel} onClick={props.onMorePress}>
          +{props.extra}
        </button>
      ) : null}
    </span>
  )
}
