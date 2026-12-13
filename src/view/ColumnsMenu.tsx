import { Check } from 'lucide-react'
import { PopupMenu } from './PopupMenu'

/** ColumnsMenu props. */
export interface ColumnsMenuProps {
  /** Anchor in viewport coordinates (the trigger's client point or its rect's bottom-left). */
  x: number
  y: number
  /** Whether the changes column is shown (the item's aria-checked). */
  changesVisible: boolean
  /** Locale-resolved labels. */
  labels: {
    title: string
    showChanges: string
  }
  /** Toggle the changes column (the caller closes the menu as well). */
  onToggleChanges: () => void
  /** Close request from an outside pointer press or Escape. */
  onClose: () => void
}

/**
 * One-item columns menu: a checkbox item showing the changes column.
 */
export function ColumnsMenu(props: ColumnsMenuProps) {
  return (
    <PopupMenu x={props.x} y={props.y} className="col-menu" ariaLabel={props.labels.title} onClose={props.onClose}>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={props.changesVisible}
        className="col-menu-item"
        onClick={props.onToggleChanges}
      >
        <span className="col-menu-check" aria-hidden="true">
          {props.changesVisible ? <Check /> : null}
        </span>
        {props.labels.showChanges}
      </button>
    </PopupMenu>
  )
}
