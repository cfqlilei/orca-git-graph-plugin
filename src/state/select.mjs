// Panel selectors (REQ-005 / REQ-007 / REQ-009, plan §6.2.3 table and search sections): the
// decisions the components panel made inside JSX (effective column widths, refs cell model,
// message truncation, search parameter mapping, WIP row visibility) as pure functions, so the html
// view stays a thin shell around the renderer.
import {
  BASE_WIDTHS,
  badgeCharBudget,
  graphWidthFloorOf,
  MESSAGE_CHAR_MAX,
  MIN_WIDTHS,
  REFS_ICON_GAP_PX,
  REFS_ICON_PX,
  scalePx
} from '../logic/table-metrics.mjs'
import { badgeFlagsOf, clipTextByUnits, ellipsizeLabel, extraRefCount, primaryRefOf } from '../logic/refs-cell.mjs'
import { changesTextOf } from '../logic/changes-cell.mjs'
import { workerSearchFields } from '../logic/search-matcher.mjs'

/**
 * Effective width of one fixed column: an autofit override wins, otherwise the preset scaling
 * clamps at the column's own shrink floor.
 * @param {Record<string, number>} colWidths autofit overrides (colId → px)
 * @param {string} colId column id
 * @param {number} widthScale preset scale factor
 * @returns {number} width (px)
 */
export function colWidthOf(colWidths, colId, widthScale) {
  return colWidths[colId] ?? scalePx(BASE_WIDTHS[colId], widthScale, MIN_WIDTHS[colId])
}

/**
 * Graph column content width: lane count × slot width plus 8px breathing room (the components
 * panel's `laneCount * geo.slotPx + 8`).
 * @param {number} laneCount lanes on the page
 * @param {number} slotPx lane tier slot width
 * @returns {number}
 */
export function graphContentWidth(laneCount, slotPx) {
  return laneCount * slotPx + 8
}

/**
 * Rendered graph column width: a finite drag override wins over the lane content width, so the
 * column may be narrowed below the lanes (the content then scrolls horizontally); the override
 * floors at graphWidthFloorOf (24px, or the content width when that is narrower). A non-finite
 * override falls back to the content width.
 * @param {number} laneCount lanes on the page
 * @param {number} slotPx lane tier slot width
 * @param {number | null | undefined} overridePx persisted drag width
 * @returns {number}
 */
export function graphWidthOf(laneCount, slotPx, overridePx) {
  const contentWidth = graphContentWidth(laneCount, slotPx)
  return typeof overridePx === 'number' && Number.isFinite(overridePx)
    ? Math.max(graphWidthFloorOf(contentWidth), overridePx)
    : contentWidth
}

/**
 * Branch facts the refs badges read, keyed by name: the name set classifies the refs and the meta
 * map carries the status icon facts (REQ-001..003, REQ-008).
 * @param {Array<{name: string, isHead: boolean, pushed: boolean, worktree: string|null}>} branchList
 * @returns {{names: Set<string>, meta: Map<string, {isHead: boolean, pushed: boolean, worktree: string|null}>}}
 */
export function branchLookupOf(branchList) {
  const names = new Set()
  const meta = new Map()
  for (const branch of branchList) {
    names.add(branch.name)
    meta.set(branch.name, {
      isHead: branch.isHead === true,
      pushed: branch.pushed === true,
      worktree: branch.worktree ?? null
    })
  }
  return { names, meta }
}

/**
 * refs cell view model: the single primary badge, the folded count and the badge status facts.
 * The label is not pre-truncated — the cell flexes the badge and CSS ellipsizes what does not fit.
 * @param {{kind: 'commit' | 'wip', refs: string[]}} row table row view model
 * @param {{names: Set<string>, meta: Map<string, object>}} lookup branch facts of the repository
 * @returns {{primary: object | null, extra: number, flags: {head: boolean, pushed: boolean, worktree: string | null}}}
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
    changes: changesTextOf(row)
  }))
}

/**
 * Pixel width the status icons take inside one branch badge: REFS_ICON_PX per icon plus
 * REFS_ICON_GAP_PX between neighbours; no icon means no width.
 * @param {{head: boolean, pushed: boolean, worktree: string | null}} flags badge status facts
 * @returns {number}
 */
export function refsIconPxOf(flags) {
  const count = (flags.pushed ? 1 : 0) + (flags.head ? 1 : 0) + (flags.worktree !== null ? 1 : 0)
  return count === 0 ? 0 : count * REFS_ICON_PX + (count - 1) * REFS_ICON_GAP_PX
}

/**
 * Worker search parameter for graph.load: only an ok, non-empty search with a git-mappable field
 * sends one (sha has no git filter counterpart and stays panel-local).
 * @param {{ok: boolean, text?: string, field?: string}} compiled compileSearch result
 * @param {boolean} caseSensitive case-sensitivity toggle
 * @returns {{text: string, caseSensitive: boolean, fields: Array<'message' | 'author'>} | undefined}
 */
export function searchParamOf(compiled, caseSensitive) {
  if (!compiled.ok || compiled.text === '') {
    return undefined
  }
  const fields = workerSearchFields(compiled.field)
  if (fields === null) {
    return undefined
  }
  return { text: compiled.text, caseSensitive, fields }
}

/**
 * Panel-local row filter (the worker prefilters message/author by git; sha and re-filtering of the
 * loaded page happen here). An invalid compile keeps the whole page.
 * @param {Array<object>} rows table row view models
 * @param {{ok: boolean, text?: string, field?: string, test?: (value: string) => boolean}} compiled compileSearch result
 * @returns {Array<object>} filtered rows
 */
export function filterRowsBySearch(rows, compiled) {
  if (!compiled.ok || compiled.text === '') {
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
  if (!ctx.wipVisible) {
    return commits
  }
  return [{ sha: 'WIP', parents: [ctx.headSha ?? ''], refs: [] }, ...commits]
}

/**
 * Branch focus derived from the one branch-filter source: 'all' and 'current' keep no focus, a
 * concrete branch focuses its tip only when the loaded branch list knows that branch.
 * @param {string} branchFilter current branch filter ('all' | 'current' | a branch name)
 * @param {Array<{name: string, sha: string}>} branchList branches of the selected repository
 * @returns {{name: string, sha: string} | null} focus or null (no branch, unknown branch, no sha)
 */
export function branchFocusOf(branchFilter, branchList) {
  if (branchFilter === 'all' || branchFilter === 'current') {
    return null
  }
  const branch = branchList.find((item) => item.name === branchFilter)
  if (!branch || typeof branch.sha !== 'string') {
    return null
  }
  return { name: branch.name, sha: branch.sha }
}

/**
 * Whether the WIP virtual row shows: a HEAD exists, the working tree has changes, and the branch
 * filter keeps the whole window ('all' | 'current'). A concrete branch window is anchored at that
 * branch's tip, so the working tree has no row there.
 * @param {{files: unknown[]} | null} wip wip.status answer
 * @param {string | null} headSha HEAD sha of the selected repository
 * @param {string} branchFilter current branch filter ('all' | 'current' | a branch name)
 * @returns {boolean}
 */
export function wipVisibleOf(wip, headSha, branchFilter) {
  return (
    wip !== null &&
    headSha !== null &&
    wip.files.length > 0 &&
    (branchFilter === 'all' || branchFilter === 'current')
  )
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
