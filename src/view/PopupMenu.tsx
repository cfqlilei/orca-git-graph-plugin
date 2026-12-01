// CMP-013 PopupMenu: the shared floating-menu shell (plan DP-20261201-11 D-005). The columns menu
// and the commit-row menu both need the same fixed anchoring, viewport clamp, outside-press close
// and Escape close, so that logic lives here once. The caller supplies the visible class (which
// owns the width token the left clamp reads) and the menu content.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/** Gap between the menu edge and the viewport edge (px). */
const VIEWPORT_GAP = 8

/** PopupMenu props. */
export interface PopupMenuProps {
  /** Anchor in viewport coordinates (the trigger's client point). */
  x: number
  y: number
  /** Extra class of the visible menu surface (owns `--popup-menu-width` and the item styling). */
  className: string
  /** Accessible menu name. */
  ariaLabel: string
  /** Menu content (items of the caller's role). */
  children: ReactNode
  /** Close request from an outside pointer press or Escape. */
  onClose: () => void
}

/**
 * Fixed-position menu anchored at a viewport point, clamped inside the viewport on both axes.
 */
export function PopupMenu(props: PopupMenuProps) {
  /** Menu root, used to tell an inside press from an outside one. */
  const rootRef = useRef<HTMLDivElement | null>(null)
  /** Rendered top: the anchor, pulled up when the menu would overflow the viewport bottom. */
  const [top, setTop] = useState(props.y)
  useLayoutEffect(() => {
    const node = rootRef.current
    if (node === null) {
      return
    }
    // The menu height is only known after it renders (a row menu is taller than the anchor point
    // allows), so the bottom clamp is measured instead of guessed.
    setTop(Math.max(0, Math.min(props.y, window.innerHeight - node.offsetHeight - VIEWPORT_GAP)))
  }, [props.x, props.y])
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
      className={`popup-menu ${props.className}`}
      role="menu"
      aria-label={props.ariaLabel}
      // The left clamp keeps the menu on screen when the anchor sits near the right edge; the
      // width token matches the menu's min-width (the measured top carries the bottom clamp).
      style={{
        left: `clamp(0px, ${props.x}px, calc(100vw - var(--popup-menu-width) - ${VIEWPORT_GAP}px))`,
        top
      }}
    >
      {props.children}
    </div>
  )
}
