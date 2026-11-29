// Panel error-state classification (P5, TC-006): which of the four states a failed read lands in.
// Pure function: the panel maps its error atom to a message key and a retry decision.


/**
 * @typedef {'noContext'|'hostTooOld'|'hostUnavailable'|'readFailed'} ErrorKind
 */

/** Messages that mean the workspace's owner host cannot be reached (no error code survives the hop). */
const UNREACHABLE_HINTS = [/ssh/i, /unsupported_host/i, /unreachable/i, /not reachable/i, /host .*down/i]

/**
 * Classify a failed read.
 * `unavailable` is the host's code for "the owner of this workspace cannot be reached" (an SSH
 * host, a paired server without its row); every other failure is a plain read failure.
 * @param {unknown} error thrown by plugin.request
 * @returns {ErrorKind}
 */
export function classifyError(error) {
  const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  const message = error instanceof Error ? error.message : String(error)
  if (code === 'unavailable' || UNREACHABLE_HINTS.some((pattern) => pattern.test(message))) {
    return 'hostUnavailable'
  }
  return 'readFailed'
}

/**
 * The ping answer's verdict: the worker reports `ok:false` when the host lacks the git methods.
 * @param {{ok: boolean}|null|undefined} answer worker ping answer
 * @returns {ErrorKind|null} null when the host is capable
 */
export function errorKindOfPing(answer) {
  return answer && answer.ok === true ? null : 'hostTooOld'
}
