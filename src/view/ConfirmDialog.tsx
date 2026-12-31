// CMP-104 ConfirmDialog: one confirmation card for the destructive file action and the branch
// switch dialogs (plan DP-20261208-01 §6.2.2, DP-20261221-03). It reuses the name dialog's
// overlay/card styles but carries no input: the discard copy states what happens to the file
// (index content restored, or untracked file deleted), and while its action runs the dialog cannot
// be closed. A null cancelLabel renders the single-button warning mode.
import { useEffect, type ReactNode } from 'react'

/** ConfirmDialog props. */
export interface ConfirmDialogProps {
  title: string
  body: ReactNode
  confirmLabel: string
  /** Cancel button label; null/undefined renders the single-button warning mode. */
  cancelLabel?: string | null
  /** One write action in flight: the dialog cannot be closed or confirmed again. */
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Centered confirmation dialog over a dimming overlay.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  // Escape closes the dialog, except while its action runs (the result must land somewhere).
  useEffect(() => {
    /** Close request from the Escape key. */
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !props.busy) {
        props.onCancel()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [props.busy, props.onCancel])
  return (
    <div
      className="dialog-overlay"
      // A press on the overlay itself (not the card) cancels, like Escape.
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !props.busy) {
          props.onCancel()
        }
      }}
    >
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={props.title}>
        <strong className="dialog-title">{props.title}</strong>
        <span className="dialog-body">{props.body}</span>
        <div className="dialog-actions">
          {typeof props.cancelLabel === 'string' ? (
            <button type="button" onClick={props.onCancel} disabled={props.busy}>
              {props.cancelLabel}
            </button>
          ) : null}
          <button type="button" onClick={props.onConfirm} disabled={props.busy}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
