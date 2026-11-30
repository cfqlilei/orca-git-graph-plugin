// CMP-001 WorkspaceLocation: the footer identity strip. The first row is the focused workspace
// path with a copy action; the remote toggle and its second row appear only when the selected
// repository has a remote (DP-20261201-01 §6.2.3). View-local state is the expand flag and the
// transient copy feedback; the data comes from the store through App.
import { useEffect, useRef, useState } from 'react'
import { splitLocation } from '../logic/location-text.mjs'
import { showRemoteToggle } from '../logic/remote-url.mjs'
import { copyText } from './clipboard.mjs'

/** Footer labels resolved by App from the locale pack. */
export interface WorkspaceLocationLabels {
  loading: string
  copyPath: string
  copyRemote: string
  expand: string
  collapse: string
  copied: string
  copyFailed: string
}

/** WorkspaceLocation props: the two metadata values plus the loading flag and labels. */
export interface WorkspaceLocationProps {
  path: string | null
  remoteUrl: string | null
  loading: boolean
  labels: WorkspaceLocationLabels
}

/** Copy feedback: which row was pressed and whether the clipboard write succeeded. */
interface CopyFeedback {
  target: 'path' | 'remote'
  ok: boolean
}

/** Clipboard feedback lifetime (ms). */
const FEEDBACK_MS = 1500

/** Two overlapping rectangles: the copy glyph, independent of the system font. */
function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="5.5" y="5.5" width="8" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v7.5A1.5 1.5 0 0 0 3 12h.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  )
}

/**
 * One location line: the head shrinks and ellipsizes, the tail (last segment or root) stays put,
 * and the title carries the full string for hover (TC-002).
 * @param {{text: string, className: string}} props
 */
function LocationText({ text, className }: { text: string; className: string }) {
  const { head, tail } = splitLocation(text)
  return (
    <span className={className} title={text}>
      <span className="location-head">{head}</span>
      <span className="location-tail">{tail}</span>
    </span>
  )
}

/**
 * Footer path row plus the optional remote row: copies through the click gesture and collapses
 * the remote row whenever the workspace or repository changes underneath it.
 */
export function WorkspaceLocation({ path, remoteUrl, loading, labels }: WorkspaceLocationProps) {
  const [expanded, setExpanded] = useState(false)
  const [feedback, setFeedback] = useState<CopyFeedback | null>(null)
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Another workspace/repository owns another path: the expand state and any feedback reset.
  useEffect(() => {
    setExpanded(false)
    setFeedback(null)
  }, [path, remoteUrl])

  // Drop a pending feedback timer when the panel unmounts.
  useEffect(
    () => () => {
      if (feedbackTimer.current !== null) {
        clearTimeout(feedbackTimer.current)
      }
    },
    []
  )

  /** Copy one row's text and show the transient success/failure feedback. */
  function copy(target: 'path' | 'remote', text: string) {
    const ok = copyText({ document, text })
    setFeedback({ target, ok })
    if (feedbackTimer.current !== null) {
      clearTimeout(feedbackTimer.current)
    }
    feedbackTimer.current = setTimeout(() => {
      feedbackTimer.current = null
      setFeedback(null)
    }, FEEDBACK_MS)
  }

  /** Feedback copy of one row, or null while it is not that row's turn. */
  function feedbackOf(target: 'path' | 'remote'): string | null {
    if (feedback === null || feedback.target !== target) {
      return null
    }
    return feedback.ok ? labels.copied : labels.copyFailed
  }

  const pathFeedback = feedbackOf('path')
  const remoteFeedback = feedbackOf('remote')
  return (
    <footer className="status-line muted workspace-location">
      <div className="location-row">
        {!loading && path !== null ? (
          <>
            <LocationText text={path} className="location-path" />
            <button
              type="button"
              className="icon-button location-copy"
              title={labels.copyPath}
              aria-label={labels.copyPath}
              onClick={() => copy('path', path)}
            >
              <CopyIcon />
            </button>
            {pathFeedback !== null ? <span className="location-feedback">{pathFeedback}</span> : null}
            {showRemoteToggle(remoteUrl) ? (
              <button
                type="button"
                className="icon-button location-toggle"
                title={expanded ? labels.collapse : labels.expand}
                aria-label={expanded ? labels.collapse : labels.expand}
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? '▾' : '▸'}
              </button>
            ) : null}
          </>
        ) : (
          <span className="location-path">{labels.loading}</span>
        )}
      </div>
      {expanded && remoteUrl !== null ? (
        <div className="location-row remote-row">
          <LocationText text={remoteUrl} className="location-remote" />
          <button
            type="button"
            className="icon-button location-copy"
            title={labels.copyRemote}
            aria-label={labels.copyRemote}
            onClick={() => copy('remote', remoteUrl)}
          >
            <CopyIcon />
          </button>
          {remoteFeedback !== null ? <span className="location-feedback">{remoteFeedback}</span> : null}
        </div>
      ) : null}
    </footer>
  )
}
