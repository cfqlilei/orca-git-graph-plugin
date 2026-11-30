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
  scalePx
} from '../logic/table-metrics.mjs'
import { clipTextByUnits, ellipsizeLabel, extraRefCount, primaryRefOf } from '../logic/refs-cell.mjs'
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
 * refs cell view model: the single primary badge plus the folded count. The label is not
 * pre-truncated — the cell flexes the badge and CSS ellipsizes what does not fit.
 * @param {{kind: 'commit' | 'wip', refs: string[]}} row table row view model
 * @returns {{primary: object | null, extra: number}} primary ref entry (null without refs) and '+N'
 */
export function refsCellOf(row) {
  return { primary: primaryRefOf(row.refs), extra: extraRefCount(row.refs) }
}

/** refs column autofit text: exactly what the cell renders (WIP mark + primary badge + count). */
function refsMeasureTextOf(row) {
  const { primary, extra } = refsCellOf(row)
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
 * @returns {Array<Record<string, string>>}
 */
export function autofitRowsOf(rows) {
  return rows.map((row) => ({
    refs: refsMeasureTextOf(row),
    message: row.message,
    author: row.author,
    datetime: row.datetime,
    sha: row.kind === 'wip' ? 'WIP' : row.sha.slice(0, 7),
    changes: changesTextOf(row)
  }))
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
