// Gesture clipboard for the footer copy buttons (DP-20261201-01 §6.2.3): the panel guest denies
// the async clipboard API (D-005), but `document.execCommand('copy')` still works inside the click
// gesture. The document is injected so the whole write is unit-testable.

/**
 * Copy one string through a hidden textarea plus `execCommand('copy')`. The temporary node is
 * removed on every path; a throwing or refusing command is the defined "copy failed" answer.
 * @param {{document: Document, text: string}} options target document and clipboard text
 * @returns {boolean} whether the copy command succeeded
 */
export function copyText({ document, text }) {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  let copied = false
  try {
    copied = document.execCommand('copy')
  } catch {
    copied = false
  } finally {
    textarea.remove()
  }
  return copied
}
