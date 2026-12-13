// Panel selectors (REQ-005 / REQ-007 / REQ-009, plan §6.2.3 table and search sections): the
// decisions the components panel made inside JSX (effective column widths, refs cell model,
// message truncation, search parameter mapping, WIP row visibility) as pure functions, so the html
// view stays a thin shell around the renderer.
import {
  badgeCharBudget,
  GRAPH_DEFAULT_PX,
  GRAPH_MIN_PX,
  graphMaxWidthOf,
  MESSAGE_CHAR_MAX,
  REFS_ICON_GAP_PX,
  REFS_ICON_PX
} from '../logic/table-metrics.mjs'
import { LANE_SLOT_PX } from '../logic/lane-layout.mjs'
import { badgeFlagsOf, clipTextByUnits, ellipsizeLabel, extraRefCount, primaryRefOf } from '../logic/refs-cell.mjs'
import { changesTitleOf } from '../logic/changes-cell.mjs'
import { workerSearchFields } from '../logic/search-matcher.mjs'

export function graphContentWidth(laneCount) {
  return (laneCount + 1) * LANE_SLOT_PX
}

export function graphWidthOf(laneCount, overridePx) {
  if (!Number.isFinite(overridePx)) return GRAPH_DEFAULT_PX
  return Math.min(graphMaxWidthOf(graphContentWidth(laneCount)), Math.max(GRAPH_MIN_PX, overridePx))
}

/**
 * Branch facts the refs badges read, keyed by name: the name set classifies the refs and the meta
 * map carries the status icon facts (REQ-001..003, REQ-008).
 * @param {Array<{name: string, isHead: boolean, pushed: boolean, worktree: boolean}>} branchList
 * @returns {{names: Set<string>, meta: Map<string, {isHead: boolean, pushed: boolean, worktree: boolean}>}}
 */
export function branchLookupOf(branchList) {
  const names = new Set()
  const meta = new Map()
  for (const branch of branchList) {
    names.add(branch.name)
    meta.set(branch.name, {
      isHead: branch.isHead === true,
      pushed: branch.pushed === true,
      worktree: branch.worktree === true
    })
  }
  return { names, meta }
}

/**
 * refs cell view model: the single primary badge, the folded count and the badge status facts.
 * The label is not pre-truncated — the cell flexes the badge and CSS ellipsizes what does not fit.
 * @param {{kind: 'commit' | 'wip', refs: string[]}} row table row view model
 * @param {{names: Set<string>, meta: Map<string, object>}} lookup branch facts of the repository
 * @returns {{primary: object | null, extra: number, flags: {head: boolean, pushed: boolean, worktree: boolean}}}
 *   primary ref entry (null without refs), '+N' and the status icon facts
 */
export function refsCellOf(row, lookup) {
  const primary = primaryRefOf(row.refs, lookup.names)
  return {
    primary,
    extra: extraRefCount(row.refs, lookup.names),
    flags: badgeFlagsOf(primary, primary === null ? null : (lookup.meta.get(primary.label) ?? null))
  }
}

/**
 * Connector state of one row: a line exists exactly when the row carries a primary badge, and the
 * checked-out row (HEAD commit row or the WIP row) draws it thick. The color is not decided here:
 * the view paints every connector in its own row's lane color, so badge border, cell segment,
 * bridge and node circle share one source. The badge is classified with the same local-branch set
 * as the refs cell, so a slash-named local branch still counts as a branch.
 * @param {{kind: 'commit' | 'wip', isHead: boolean, refs: string[]}} row table row view model
 * @param {ReadonlySet<string>} localBranches local branch names of the repository
 * @returns {{current: boolean} | null}
 */
export function refsLinkOf(row, localBranches) {
  const primary = primaryRefOf(row.refs, localBranches)
  if (primary === null) {
    return null
  }
  return { current: row.isHead === true || row.kind === 'wip' }
}

/** refs column autofit text: exactly what the cell renders (WIP mark + primary badge + count). */
function refsMeasureTextOf(row, lookup) {
  const { primary, extra } = refsCellOf(row, lookup)
  const parts = []
  if (row.kind === 'wip') {
    parts.push('WIP')
  }
  if (primary !== null) {
    parts.push(primary.label)
  }
  if (extra > 0) {
    parts.push(`+${extra}`)
  }
  return parts.join(' ')
}

/**
 * Rows the double-press autofit measures: one string per column id, changes included (the
 * changes-cell formatter is the single text source the cell render also uses).
 * @param {Array<object>} rows table row view models
 * @param {{names: Set<string>, meta: Map<string, object>}} lookup branch facts of the repository
 * @returns {Array<Record<string, string>>}
 */
export function autofitRowsOf(rows, lookup) {
  return rows.map((row) => ({
    refs: refsMeasureTextOf(row, lookup),
    message: row.message,
    author: row.author,
    datetime: row.datetime,
    sha: row.kind === 'wip' ? 'WIP' : row.sha.slice(0, 7),
    changes: changesTitleOf(row)
  }))
}

/**
 * Pixel width the status icons take inside one branch badge: REFS_ICON_PX per icon plus
 * REFS_ICON_GAP_PX between neighbours; no icon means no width.
 * @param {{head: boolean, pushed: boolean, worktree: boolean}} flags badge status facts
 * @returns {number}
 */
export function refsIconPxOf(flags) {
  const count = (flags.pushed ? 1 : 0) + (flags.head ? 1 : 0) + (flags.worktree ? 1 : 0)
  return count === 0 ? 0 : count * REFS_ICON_PX + (count - 1) * REFS_ICON_GAP_PX
}

export function searchParamOf(compiled) {
  if (compiled.text === '') {
    return undefined
  }
  const fields = workerSearchFields(compiled.field)
  if (fields === null) {
    return undefined
  }
  return { text: compiled.text, caseSensitive: false, fields }
}

export function filterRowsBySearch(rows, compiled) {
  if (compiled.text === '') {
    return rows
  }
  return rows.filter((row) => {
    const value = compiled.field === 'message' ? row.message : compiled.field === 'author' ? row.author : row.sha
    return compiled.test(value)
  })
}

/**
 * Layout input of the graph: the WIP virtual commit sits on top of HEAD when visible.
 * @param {Array<{sha: string, parents: string[], refs: string[]}>} commits page rows
 * @param {{wipVisible: boolean, headSha: string | null}} ctx
 * @returns {Array<{sha: string, parents: string[], refs: string[]}>}
 */
export function layoutInputOf(commits, ctx) {
  if (!ctx.wipVisible || ctx.headSha === null) {
    return commits
  }
  return [{ sha: 'WIP', parents: [ctx.headSha], refs: [] }, ...commits]
}

export function headShaOf(state) {
  return state.repos.find(repo => repo.key === state.repoKey)?.head ?? null
}

export function mainlineShaOf(state) {
  if (state.search !== '') return null
  if (state.branchFilter === 'HEAD') return headShaOf(state)
  return state.branchList.find(branch => branch.name === state.branchFilter)?.sha || null
}

export function wipVisibleOf(wip, headSha) {
  return wip !== null && headSha !== null && wip.files.length > 0
}

/**
 * Message cell text: a fit override truncates by width units (the same scale as autofit), the
 * grow mode caps at the conservative character limit; either way the full value stays in the
 * tooltip.
 * @param {string} message full commit subject
 * @param {{fitWidth: number | null}} opts fit override width (null while the column grows)
 * @returns {string}
 */
export function messageTextOf(message, opts) {
  if (opts.fitWidth !== null) {
    return clipTextByUnits(message, badgeCharBudget(opts.fitWidth))
  }
  return ellipsizeLabel(message, MESSAGE_CHAR_MAX)
}
