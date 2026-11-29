// Refs-cell pure functions (revamp 2 plan §6.2.3 refs column, REQ-003): classify the row's ref
// decoration into one primary badge plus an extra count, with display helpers — the 16-char
// pre-ellipsis (the host Badge cannot truncate, F-006) and the ahead/behind text.
// The worker expands 'HEAD -> x' into the whole plus the bare branch name; the bare name
// duplicating the arrow form is skipped (the classifyRefs dedup rule, carried over unchanged).

/** 'HEAD -> ' arrow prefix length. */
const ARROW = 'HEAD -> '

/** Primary-ref kind: 'head' covers both the arrow form and a detached bare HEAD. */

/**
 * Classify the raw ref list into badge entries, arrow-duplicate skipped.
 * @param {string[]} refs raw refs decoration from the worker
 * @returns {Array<{kind: 'head' | 'branch' | 'tag' | 'remote', label: string, tone: 'accent' | 'neutral' | 'success' | 'warning'}>}
 */
function classifyEntries(refs) {
  const arrowBranch = refs.find((ref) => ref.startsWith(ARROW))?.slice(ARROW.length)
  const out = []
  for (const ref of refs) {
    if (ref.startsWith('tag: ')) {
      out.push({ kind: 'tag', label: ref.slice(5), tone: 'success' })
    } else if (ref.startsWith(ARROW)) {
      out.push({ kind: 'head', label: ref.slice(ARROW.length), tone: 'accent' })
    } else if (ref === 'HEAD') {
      out.push({ kind: 'head', label: 'HEAD', tone: 'warning' })
    } else if (ref === arrowBranch) {
      continue
    } else if (ref.includes('/')) {
      out.push({ kind: 'remote', label: ref, tone: 'neutral' })
    } else {
      out.push({ kind: 'branch', label: ref, tone: 'accent' })
    }
  }
  return out
}

/** Primary-selection priority: HEAD arrow > local branch > tag > remote. */
const PRIORITY = { head: 0, branch: 1, tag: 2, remote: 3 }

/**
 * The single badge this row renders: the highest-priority ref of the list.
 * @param {string[]} refs raw refs decoration
 * @returns {{kind: 'head' | 'branch' | 'tag' | 'remote', label: string, tone: 'accent' | 'neutral' | 'success' | 'warning'} | null}
 *   null when the row carries no refs
 */
export function primaryRefOf(refs) {
  const entries = classifyEntries(refs)
  if (entries.length === 0) {
    return null
  }
  let best = entries[0]
  for (const entry of entries) {
    if (PRIORITY[entry.kind] < PRIORITY[best.kind]) {
      best = entry
    }
  }
  return best
}

/**
 * Refs beyond the primary one (the '+N' count; arrow-duplicate deduped).
 * @param {string[]} refs raw refs decoration
 * @returns {number}
 */
export function extraRefCount(refs) {
  const count = classifyEntries(refs).length
  return count === 0 ? 0 : count - 1
}

/**
 * Pre-ellipsis a ref name for the non-truncating host Badge: over-long names cut to the first
 * max-1 characters plus an ellipsis.
 * @param {string} name ref display name
 * @param {number} [max] maximum character count (default 16)
 */
export function ellipsizeRef(name, max = 16) {
  const chars = Array.from(name)
  if (chars.length <= max) {
    return name
  }
  return chars.slice(0, max - 1).join('') + '…'
}

/**
 * Ahead/behind display text: '↑2 ↓1' with only positive parts, '' when neither side has a count.
 * @param {number | null} ahead commits ahead of upstream (null without an upstream)
 * @param {number | null} behind commits behind upstream
 * @returns {string}
 */
export function aheadBehindText(ahead, behind) {
  const parts = []
  if (ahead !== null && ahead > 0) {
    parts.push(`↑${ahead}`)
  }
  if (behind !== null && behind > 0) {
    parts.push(`↓${behind}`)
  }
  return parts.join(' ')
}
