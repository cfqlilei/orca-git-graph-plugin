// CMP-014 RowContextMenu: the grouped commit-row actions (plan DP-20261201-11 §6.2.3 item 6). The
// model (visibility and disabled flags) comes from logic/row-menu; this component only renders
// buttons and separators between the non-empty groups, so an empty group never reaches the DOM.
import { Fragment } from 'react'
import { PopupMenu } from './PopupMenu'

/** One visible row-menu entry (the id is dispatched back on select). */
export interface RowMenuItem {
  id: string
  label: string
  disabled?: boolean
}

/** RowContextMenu props. */
export interface RowContextMenuProps {
  x: number
  y: number
  /** Non-empty groups in render order; a separator sits between two groups. */
  groups: RowMenuItem[][]
  /** Accessible menu name. */
  ariaLabel: string
  /** Item select (the caller closes the menu through onClose right after). */
  onSelect: (id: string) => void
  onClose: () => void
}

/**
 * One grouped context menu: `fetch/pull`, branch and copy actions, address copies.
 */
export function RowContextMenu(props: RowContextMenuProps) {
  return (
    <PopupMenu x={props.x} y={props.y} className="row-menu" ariaLabel={props.ariaLabel} onClose={props.onClose}>
      {props.groups.map((group, index) => (
        // The first item id names the group: ids are unique across the whole menu.
        <Fragment key={group[0].id}>
          {index > 0 ? <div role="separator" className="popup-menu-separator" /> : null}
          {group.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="popup-menu-item"
              disabled={item.disabled === true}
              onClick={() => {
                props.onSelect(item.id)
                props.onClose()
              }}
            >
              {item.label}
            </button>
          ))}
        </Fragment>
      ))}
    </PopupMenu>
  )
}
