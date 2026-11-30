// Middle-ellipsis split for the footer path and remote rows (DP-20261201-01 §6.2.3): the last
// segment stays fixed and the leading text is the shrinkable part, so a long path keeps its
// directory name on screen.

/**
 * Split one location string at its last separator (`/` or `\`). A root path or a string without a
 * separator is all tail, which keeps it fully visible.
 * @param {string} text absolute path or remote address
 * @returns {{head: string, tail: string}} leading text (separator included) and last segment
 */
export function splitLocation(text) {
  if (text === '') {
    return { head: '', tail: '' }
  }
  const index = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\'))
  const tail = text.slice(index + 1)
  if (tail === '') {
    return { head: '', tail: text }
  }
  return { head: text.slice(0, index + 1), tail }
}
