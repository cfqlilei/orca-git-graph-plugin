// CMP-015 NameDialog: one branch-name input shared by the create and switch actions (plan
// DP-20261201-11 §6.2.3 item 7). The two local rules are stated in place; a host refusal arrives
// through `error` and the dialog stays open so the name can be corrected and retried.
import { useEffect, useRef, useState } from 'react'
import { branchNameErrorKey } from '../logic/branch-name.mjs'

/** NameDialog labels resolved by App. */
export interface NameDialogLabels {
  placeholder: string
  confirm: string
  cancel: string
  nameRequired: string
  nameLeadingDash: string
}

/** NameDialog props. */
export interface NameDialogProps {
  mode: 'create' | 'switch'
  title: string
  /** One write action in flight (the panel reload it triggered included): the dialog cannot be
   *  closed or submitted again until it settles. */
  busy: boolean
  /** Host refusal reason; '' while none. */
  error: string
  labels: NameDialogLabels
  /** Submit a locally valid, trimmed name (the caller keeps the dialog on failure). */
  onSubmit: (name: string) => void
  onCancel: () => void
}

/**
 * Centered branch-name dialog over a dimming overlay.
 */
export function NameDialog(props: NameDialogProps) {
  /** Current input value (trimmed at submit). */
  const [value, setValue] = useState('')
  /** Local rule violation of the last submit; null while none. */
  const [localError, setLocalError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  // Opening the dialog must land the caret in the input: the name is the only field.
  useEffect(() => {
    inputRef.current?.focus()
  }, [])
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
  /** Validate locally and hand a clean name to the caller. */
  function submit(): void {
    if (props.busy) {
      return
    }
    const name = value.trim()
    const key = branchNameErrorKey(name)
    if (key !== null) {
      setLocalError(key === 'leadingDash' ? props.labels.nameLeadingDash : props.labels.nameRequired)
      return
    }
    setLocalError(null)
    props.onSubmit(name)
  }
  const errorText = localError ?? (props.error === '' ? null : props.error)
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
      <div className="dialog" role="dialog" aria-modal="true" aria-label={props.title} data-mode={props.mode}>
        <strong className="dialog-title">{props.title}</strong>
        <input
          ref={inputRef}
          className={errorText === null ? 'dialog-input' : 'dialog-input invalid'}
          aria-label={props.labels.placeholder}
          placeholder={props.labels.placeholder}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setLocalError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              submit()
            }
          }}
        />
        {errorText === null ? null : <span className="dialog-error">{errorText}</span>}
        <div className="dialog-actions">
          <button type="button" onClick={props.onCancel} disabled={props.busy}>
            {props.labels.cancel}
          </button>
          <button type="button" onClick={submit} disabled={props.busy}>
            {props.labels.confirm}
          </button>
        </div>
      </div>
    </div>
  )
}
