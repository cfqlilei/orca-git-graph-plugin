import { Check } from 'lucide-react'
import { TOGGLEABLE_COLUMNS, type ToggleColumn } from '../state/store.mjs'
import { PopupMenu } from './PopupMenu'

export interface ColumnsMenuProps {
  x: number
  y: number
  visibleColumns: Record<ToggleColumn, boolean>
  labels: { title: string } & Record<ToggleColumn, string>
  onToggle: (col: ToggleColumn) => void
  onClose: () => void
}

export function ColumnsMenu(props: ColumnsMenuProps) {
  return (
    <PopupMenu x={props.x} y={props.y} className="col-menu" ariaLabel={props.labels.title} onClose={props.onClose}>
      {TOGGLEABLE_COLUMNS.map((col) => (
        <button
          key={col}
          type="button"
          role="menuitemcheckbox"
          aria-checked={props.visibleColumns[col]}
          className="col-menu-item"
          onClick={() => props.onToggle(col)}
        >
          <span className="col-menu-check" aria-hidden="true">
            {props.visibleColumns[col] ? <Check /> : null}
          </span>
          {props.labels[col]}
        </button>
      ))}
    </PopupMenu>
  )
}
