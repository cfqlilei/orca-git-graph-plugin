// Refs-cell pure functions (revamp 2 plan §6.2.3 refs column, REQ-003): classify the row's ref
// decoration into one primary badge plus an extra count, and the shared text helpers — the unit
// clip the message column budgets with (DP-20261129-09 REQ-003: CJK = 2 units, the same scale
// autofit uses) and the tooltip label cap (REQ-006).
// The worker expands 'HEAD -> x' into the whole plus the bare branch name; the bare name
// duplicating the arrow form is skipped (the classifyRefs dedup rule, carried over unchanged).
// Acceptance fixes (DP-20261129-07): fullRefsOf lists exactly the refs beyond the primary badge
// (REQ-002).
// DP-20261201-04: the refs pre-ellipsis and the ahead/behind text are gone — the badge takes its
// width from the column and CSS ellipsizes the overflow.
// DP-20261201-05: the local-branch name set classifies slash-named branches as branches (REQ-008),
// and badgeFlagsOf derives the status icon facts a branch badge carries (REQ-001..003, REQ-006).
// DP-20261203-01 v2: the connector's inline variables are one pure function (REQ-002).

import { SCENE_GEOMETRY } from '../graph/scene.mjs'

/** 'HEAD -> ' arrow prefix length. */
const ARROW = 'HEAD -> '

/** Primary-ref kind: 'head' covers both the arrow form and a detached bare HEAD. */

/**
 * Classify the raw ref list into badge entries, arrow-duplicate skipped. A name in the local
 * branch set is a local branch even when it carries '/', so slash branches win the accent tone and
 * the branch priority; only names outside the set with '/' stay remote-tracking refs (REQ-008).
 * @param {string[]} refs raw refs decoration from the worker
 * @param {ReadonlySet<string>} localBranches local branch names of the repository
 * @returns {Array<{kind: 'head' | 'branch' | 'tag' | 'remote', label: string, tone: 'accent' | 'neutral' | 'success' | 'warning'}>}
 */
function classifyEntries(refs, localBranches) {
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
    } else if (localBranches.has(ref)) {
      out.push({ kind: 'branch', label: ref, tone: 'accent' })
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
 * @param {ReadonlySet<string>} localBranches local branch names of the repository
 * @returns {{kind: 'head' | 'branch' | 'tag' | 'remote', label: string, tone: 'accent' | 'neutral' | 'success' | 'warning'} | null}
 *   null when the row carries no refs
 */
export function primaryRefOf(refs, localBranches) {
  const entries = classifyEntries(refs, localBranches)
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
 * Copyable branch label of a ref list: the primary badge's label when it is a branch-bearing
 * entry (HEAD arrow, local branch or remote-tracking ref). A tag primary or an empty list has no
 * branch to copy. Shares primaryRefOf's classification so menu visibility and copy text stay one
 * rule (DP-20261221-02 REQ-002 / REQ-003).
 * @param {string[]} refs raw refs decoration
 * @param {ReadonlySet<string>} localBranches local branch names of the repository
 * @returns {string | null}
 */
export function copyBranchLabelOf(refs, localBranches) {
  const primary = primaryRefOf(refs, localBranches)
  if (primary === null || primary.kind === 'tag') {
    return null
  }
  return primary.label
}

/**
 * Refs beyond the primary one (the '+N' count; arrow-duplicate deduped).
 * @param {string[]} refs raw refs decoration
 * @param {ReadonlySet<string>} localBranches local branch names of the repository
 * @returns {number}
 */
export function extraRefCount(refs, localBranches) {
  const count = classifyEntries(refs, localBranches).length
  return count === 0 ? 0 : count - 1
}

/**
 * Raw ref strings of the expanded list: everything except the primary badge's own ref form, with
 * the arrow-duplicate bare branch skipped (REQ-002, DP-07) — the same exclusion rule as
 * extraRefCount, so the expanded list length always equals '+N'.
 * @param {string[]} refs raw refs decoration
 * @param {ReadonlySet<string>} localBranches local branch names of the repository
 * @returns {string[]}
 */
export function fullRefsOf(refs, localBranches) {
  const primary = primaryRefOf(refs, localBranches)
  const arrowBranch = refs.find((ref) => ref.startsWith(ARROW))?.slice(ARROW.length)
  return refs.filter((ref) => {
    if (ref === arrowBranch) {
      return false
    }
    if (primary === null) {
      return true
    }
    const entry = classifyEntries([ref], localBranches)[0]
    return entry.kind !== primary.kind || entry.label !== primary.label
  })
}

/**
 * Status icons one branch badge carries: the checked-out branch (check), a tip a remote-tracking
 * ref carries (cloud) and a branch some worktree checks out (folder). Tags, remote refs and a
 * detached HEAD carry none (REQ-006).
 * @param {{kind: string, label: string} | null} entry primary badge entry
 * @param {{isHead: boolean, pushed: boolean, worktree: boolean} | null} meta branch facts
 * @returns {{head: boolean, pushed: boolean, worktree: boolean}}
 */
export function badgeFlagsOf(entry, meta) {
  if (entry === null || meta === null || (entry.kind !== 'head' && entry.kind !== 'branch')) {
    return { head: false, pushed: false, worktree: false }
  }
  return { head: meta.isHead === true, pushed: meta.pushed === true, worktree: meta.worktree === true }
}

/**
 * @param {{kind: 'commit' | 'wip', isHead?: boolean}} row table row view model
 * @param {string} laneColor lane colour of the row's node
 * @returns {{'--refs-link': string, '--refs-link-w': string}}
 */
export function refsLinkStyleOf(row, laneColor) {
  return {
    '--refs-link': laneColor,
    '--refs-link-w': `${SCENE_GEOMETRY.strokeWidth}px`
  }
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

/** Host label prop hard cap (characters) — tooltips beyond it are rejected by the tree validator. */
export const LABEL_MAX_CHARS = 1024

/**
 * Pre-ellipsis a tooltip string for the host label cap: full values stay intact up to the limit,
 * longer ones pre-ellipsize.
 * @param {string} text tooltip value
 * @param {number} [max] maximum character count (default the host label cap)
 */
export function ellipsizeLabel(text, max = LABEL_MAX_CHARS) {
  return clipText(text, max)
}
