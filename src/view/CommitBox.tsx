// CMP-105 CommitBox (plan DP-20261208-02 §6.2.2): the WIP commit box — a controlled multi-line
// message, the host message-generation icon, the submit button and its status line. Everything it
// shows comes from props: the controller owns the requests and App owns the draft state, so the
// component stays a thin render of commitBoxOf's rules.
import type { KeyboardEvent } from 'react'

/** Commit status line: the success copy or a failure reason. */
export interface CommitStatusLine {
  tone: 'accent' | 'danger'
  text: string
}

/** CommitBox props. */
export interface CommitBoxProps {
  /** Draft message as typed. */
  text: string
  /** A message generation is in flight: the icon disables and shows the ongoing copy. */
  generating: boolean
  /** One panel write action is in flight (the submit shortcut stays inert). */
  busy: boolean
  /** Whether the host offers `git.commit` (false hides the whole box). */
  commitSupported: boolean
  /** Submit gating from commitBoxOf (trimmed text + rows + idle write gate). */
  canCommit: boolean
  /** The commit will stage every changed path first (empty index). */
  needsStageFirst: boolean
  /** Success or failure line of the last commit/generation; null while none is shown. */
  statusLine: CommitStatusLine | null
  labels: {
    label: string
    placeholder: string
    commit: string
    generate: string
    generating: string
    /** Reused "stage all changes" copy: the hint that the submit stages the changes group first. */
    stageAll: string
  }
  onTextChange: (text: string) => void
  onGenerate: () => void
  onCommit: () => void
}

/**
 * WIP commit box: label row (generation icon on the right), message input, submit button and the
 * status line. ⌘Enter / Ctrl+Enter submits through the same gate as the button.
 */
export function CommitBox(props: CommitBoxProps) {
  // The host capability gates the box; the caller guarantees the WIP selection (commitBoxOf).
  if (!props.commitSupported) {
    return null
  }
  /** ⌘Enter / Ctrl+Enter submits, exactly like the button (disabled while the gate blocks). */
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      if (props.canCommit && !props.busy) {
        props.onCommit()
      }
    }
  }
  return (
    <section className="commit-box">
      <header className="commit-box-head">
        <span className="commit-box-label">{props.labels.label}</span>
        {props.generating ? <span className="commit-box-hint">{props.labels.generating}</span> : null}
        <button
          type="button"
          className="commit-generate"
          aria-label={props.labels.generate}
          title={props.generating ? props.labels.generating : props.labels.generate}
          disabled={props.generating}
          onClick={props.onGenerate}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path
              d="M8 1.5l1.5 4.1 4.1 1.5-4.1 1.5L8 12.7 6.5 8.6 2.4 7.1l4.1-1.5L8 1.5z"
              fill="currentColor"
            />
          </svg>
        </button>
      </header>
      <textarea
        className="commit-input"
        rows={5}
        value={props.text}
        aria-label={props.labels.label}
        placeholder={props.labels.placeholder}
        onChange={(event) => props.onTextChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="commit-actions">
        <button
          type="button"
          className="commit-submit"
          disabled={!props.canCommit}
          onClick={props.onCommit}
        >
          {props.labels.commit}
        </button>
        {props.needsStageFirst ? <span className="commit-box-hint">{props.labels.stageAll}</span> : null}
        {props.statusLine !== null ? (
          <span className={props.statusLine.tone === 'danger' ? 'commit-status danger' : 'commit-status accent'}>
            {props.statusLine.text}
          </span>
        ) : null}
      </div>
    </section>
  )
}
