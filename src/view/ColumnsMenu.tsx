// CMP-012 ColumnsMenu: the column-visibility menu (DP-20261130-03 REQ-004). App renders one menu
// for both triggers — the table header context menu and the toolbar button — anchored at the
// trigger's viewport position. It closes on an outside pointer press, on Escape, and after its one
// item toggles a column; the item is a keyboard-operable checkbox.
import { useEffect, useRef } from 'react'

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
  /** Menu root, used to tell an inside press from an outside one. */
  const rootRef = useRef<HTMLDivElement | null>(null)
  // The listeners live on the document (the menu has no backdrop): capture the pointer press so a
  // handler inside the panel cannot swallow the close.
  useEffect(() => {
    /** Close on a pointer press outside the menu. */
    function onPointerDown(event: PointerEvent): void {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) {
        props.onClose()
      }
    }
    /** Close on Escape (the keyboard twin of the outside press). */
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        props.onClose()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [props.onClose])
  return (
    <div
      ref={rootRef}
      className="col-menu"
      role="menu"
      aria-label={props.labels.title}
      // The anchor is the trigger's viewport point; `clamp` keeps the menu on screen when that
      // point sits near the right edge (the width token matches `.col-menu`'s min-width).
      style={{
        left: `clamp(0px, ${props.x}px, calc(100vw - var(--col-menu-width) - 8px))`,
        top: props.y
      }}
    >
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={props.changesVisible}
        className="col-menu-item"
        onClick={props.onToggleChanges}
      >
        <span className="col-menu-check" aria-hidden="true">
          {props.changesVisible ? '✓' : ''}
        </span>
        {props.labels.showChanges}
      </button>
    </div>
  )
}
