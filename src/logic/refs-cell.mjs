// Refs-cell pure functions (revamp 2 plan §6.2.3 refs column, REQ-003): classify the row's ref
// decoration into one primary badge plus an extra count, with display helpers — the width-driven
// pre-ellipsis (the host Badge cannot truncate, F-006; the budget comes from the caller's
// effective column width minus the auxiliary element reservation, DP-20261129-09 REQ-004) and the
// ahead/behind text. DP-20261129-09 REQ-003: the clip works in width units (CJK = 2), the same
// scale autofit uses, so a fitted column width and its truncation budget agree.
// The worker expands 'HEAD -> x' into the whole plus the bare branch name; the bare name
// duplicating the arrow form is skipped (the classifyRefs dedup rule, carried over unchanged).
// Acceptance fixes (DP-20261129-07): fullRefsOf lists exactly the refs beyond the primary badge
// (REQ-002) and ellipsizeLabel caps tooltip strings at the host label limit (REQ-006).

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
 * Raw ref strings of the expanded list: everything except the primary badge's own ref form, with
 * the arrow-duplicate bare branch skipped (REQ-002, DP-07) — the same exclusion rule as
 * extraRefCount, so the expanded list length always equals '+N'.
 * @param {string[]} refs raw refs decoration
 * @returns {string[]}
 */
export function fullRefsOf(refs) {
  const primary = primaryRefOf(refs)
  const arrowBranch = refs.find((ref) => ref.startsWith(ARROW))?.slice(ARROW.length)
  return refs.filter((ref) => {
    if (ref === arrowBranch) {
      return false
    }
    if (primary === null) {
      return true
    }
    const entry = classifyEntries([ref])[0]
    return entry.kind !== primary.kind || entry.label !== primary.label
  })
}

/** Shared clip core: over-long text cuts to the first max-1 characters plus an ellipsis. */
function clipText(text, max) {
  const chars = Array.from(text)
  if (chars.length <= max) {
    return text
  }
  return chars.slice(0, max - 1).join('') + '…'
}

/** Width units of one character: ASCII 1, wider glyphs (CJK and friends) 2 — the same scale as
 *  the autofit unitsOf estimate, so a fitted column width and its truncation budget agree. */
function unitsOfChar(ch) {
  return ch.charCodeAt(0) > 0xff ? 2 : 1
}

/**
 * Width-budget truncation in width units (DP-20261129-09 REQ-003): the length the caller passes
 * is the same unit scale autofit uses (CJK = 2 units), so a CJK message fitted to a column width
 * no longer overflows it. One unit is reserved for the ellipsis (the content limit is
 * maxUnits - 1); text that fits exactly passes through untouched. For pure ASCII this is
 * byte-identical to the legacy per-character cut.
 * @param {string} text display text
 * @param {number} maxUnits total width-unit budget (ellipsis included)
 * @returns {string}
 */
export function clipTextByUnits(text, maxUnits) {
  if (maxUnits <= 0) {
    return ''
  }
  let total = 0
  for (const ch of text) {
    total += unitsOfChar(ch)
  }
  if (total <= maxUnits) {
    return text
  }
  const out = []
  let used = 0
  for (const ch of text) {
    const width = unitsOfChar(ch)
    if (used + width > maxUnits - 1) {
      break
    }
    out.push(ch)
    used += width
  }
  return out.join('') + '…'
}

/**
 * Pre-ellipsis a ref name for the non-truncating host Badge: the max comes from the caller's
 * width-driven budget in width units (refsBadgeBudget, REQ-001 DP-07; default keeps the legacy 16).
 * @param {string} name ref display name
 * @param {number} [max] maximum width-unit count (default 16)
 */
export function ellipsizeRef(name, max = 16) {
  return clipTextByUnits(name, max)
}

/** Host label prop hard cap (characters) — tooltips beyond it are rejected by the tree validator. */
export const LABEL_MAX_CHARS = 1024

/**
 * Clip a tooltip string to the host label cap (REQ-006, DP-07): full values stay intact up to the
 * limit, longer ones pre-ellipsize.
 * @param {string} text tooltip value
 * @param {number} [max] maximum character count (default the host label cap)
 */
export function ellipsizeLabel(text, max = LABEL_MAX_CHARS) {
  return clipText(text, max)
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
