// CMP-105 CommitBox (plan DP-20261208-02 §6.2.2): the WIP commit box — a controlled multi-line
// message, the host message-generation icon, the submit button and its status line. Everything it
// shows comes from props: the controller owns the requests and App owns the draft state, so the
// component stays a thin render of commitBoxOf's rules.
import { Check, WandSparkles } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { commitMessageRows } from '../logic/commit-box.mjs'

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
 * WIP commit box: label row (ongoing generation copy), message input with the generation icon
 * floating in its bottom-right corner, submit button and the status line. ⌘Enter / Ctrl+Enter
 * submits through the same gate as the button.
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
      </header>
      {/* The generation icon floats in the input's bottom-right corner (DP-20261211-02); the
          ongoing copy stays in the head row so the disabled button keeps the corner spot. */}
      <div className="commit-input-wrap">
        <textarea
          className="commit-input"
          rows={commitMessageRows(props.text)}
          value={props.text}
          aria-label={props.labels.label}
          placeholder={props.labels.placeholder}
          onChange={(event) => props.onTextChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="commit-generate"
          aria-label={props.labels.generate}
          title={props.generating ? props.labels.generating : props.labels.generate}
          disabled={props.generating}
          onClick={props.onGenerate}
        >
          <WandSparkles />
        </button>
      </div>
      <div className="commit-actions">
        {props.needsStageFirst ? <span className="commit-box-hint">{props.labels.stageAll}</span> : null}
        {props.statusLine !== null ? (
          <span className={props.statusLine.tone === 'danger' ? 'commit-status danger' : 'commit-status accent'}>
            {props.statusLine.text}
          </span>
        ) : null}
        <button
          type="button"
          className="commit-submit"
          disabled={!props.canCommit}
          onClick={props.onCommit}
        >
          <Check />
          {props.labels.commit}
        </button>
      </div>
    </section>
  )
}
