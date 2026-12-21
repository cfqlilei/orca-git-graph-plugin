// CMP-011 RefsCell: the primary ref badge, its status icons, the '+N' counter and the connector
// segment — the cell the components panel settled on after the worktree marker and the ahead/behind
// text were removed (REQ-001 / REQ-002). DP-20261201-05: branch badges carry cloud/check/folder
// status icons before the label (REQ-004); only the label clips, so a long branch name still
// ellipsizes inside the badge. The connector paints from the badge cluster to the cell's right
// edge; the graph column's own bridge continues it to the node circle.
import { Check, Cloud, Folder } from 'lucide-react'
import type { BadgeFlags, RefEntry } from '../logic/refs-cell.mjs'

/** RefsCell props. */
export interface RefsCellProps {
  /** WIP virtual row (shows the WIP badge next to the current branch badge). */
  isWip: boolean
  /** Primary badge entry (null when the row carries no refs). */
  primary: RefEntry | null
  /** Extra ref count (the '+N' counter). */
  extra: number
  /** Status icon facts of the primary badge (all false/empty for non-branch badges). */
  flags: BadgeFlags
  /** Localized strings (resolved once by the panel). */
  wipBadge: string
  refsMoreLabel: string
  /** Status icon tooltips: pushed to remote / current branch / worktree. */
  iconLabels: { head: string; pushed: string; worktree: string }
  /** Ref badge press: select the row and load its files, the same as the message press. */
  onBadgePress: () => void
  /** Primary badge right-click: open the commit-row menu with the badge as its switch target. */
  onBadgeContextMenu: (x: number, y: number) => void
  /** '+N' press (expand/collapse the full ref list). */
  onMorePress: () => void
}

/**
 * Status icon group in the fixed order cloud → check → folder (REQ-004); a fact that is off
 * renders no icon. Every icon is an inline stroke SVG with no text node and aria-hidden, so the
 * badge's tooltip stays its label and the badge's accessible name stays the label text.
 */
function StatusIcons(props: { flags: BadgeFlags; labels: { head: string; pushed: string; worktree: string } }) {
  return (
    <>
      {props.flags.pushed ? (
        <span className="refs-status-icon" title={props.labels.pushed}>
          <Cloud />
        </span>
      ) : null}
      {props.flags.head ? (
        <span className="refs-status-icon" title={props.labels.head}>
          <Check />
        </span>
      ) : null}
      {props.flags.worktree ? (
        <span className="refs-status-icon" title={props.labels.worktree}>
          <Folder />
        </span>
      ) : null}
    </>
  )
}

/**
 * Refs cell: WIP badge → primary badge (status icons + label) → '+N' → connector. The badge text
 * is never pre-truncated: the cell flexes the primary badge and CSS ellipsizes what does not fit
 * (REQ-006).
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
          onContextMenu={(event) => {
            // The badge right-click opens the commit-row menu with this badge as the switch target.
            event.preventDefault()
            event.stopPropagation()
            props.onBadgeContextMenu(event.clientX, event.clientY)
          }}
        >
          <StatusIcons flags={props.flags} labels={props.iconLabels} />
          <span className="badge-label">{props.primary.label}</span>
        </button>
      ) : null}
      {props.extra > 0 ? (
        <button type="button" className="badge badge-more" title={props.refsMoreLabel} onClick={props.onMorePress}>
          +{props.extra}
        </button>
      ) : null}
      {props.primary !== null ? <span className="refs-link" aria-hidden="true" /> : null}
    </span>
  )
}
