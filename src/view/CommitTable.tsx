// CMP-002 CommitTable: seven-column commit table (refs → graph → message → author → datetime → sha
// → changes), a per-row SVG graph cell, refs expansion rows and the older/newer paging footer.
// Column widths come from the selectors (preset scaling + autofit overrides + per-column floors);
// the paired double press on a column name toggles its fit, and on the graph name cycles the lane
// tier — the same gestures the components table carried.
import type { GlyphLine } from '../logic/lane-layout.mjs'
import type { Scene, SceneRow } from '../graph/scene.mjs'
import type { TableRowVM } from '../state/rows.mjs'
import type { RefEntry } from '../logic/refs-cell.mjs'
import { GraphCell } from './GraphCell'
import { RefsCell } from './RefsCell'

/** Fixed column ids carrying a width (message grows unless fitted). */
type ColId = 'refs' | 'message' | 'author' | 'datetime' | 'sha' | 'changes'

/** CommitTable props. */
export interface CommitTableProps {
  lines: GlyphLine[]
  scene: Scene
  rowsBySha: Map<string, TableRowVM>
  /** Effective column widths (px); message is the fitted width or null while it grows. */
  widths: Record<ColId, number | null>
  graphWidth: number
  selectedSha: string | null
  highlightSha: string | null
  emphasizeLane: number | null
  expandedRefsSha: string | null
  loading: boolean
  loadingMore: boolean
  empty: boolean
  emptyTitle: string
  emptyDesc: string
  hasMore: boolean
  hasNewer: boolean
  /** Locale-resolved labels. */
  labels: {
    columns: Record<ColId | 'graph', string>
    colFit: string
    laneTier: string
    refsMore: string
    worktree: string
    wipBadge: string
    loading: string
    loadOlder: string
    loadNewer: string
  }
  /** refs-cell presentation per row (already truncated by the caller's budget). */
  refsViewOf: (row: TableRowVM) => { primary: RefEntry | null; label: string; extra: number; aheadBehind: string }
  /** Ref names of an expanded row with their dot tones. */
  expandedRefsOf: (row: TableRowVM) => Array<{ label: string; tone: string }>
  onRowSelect: (sha: string) => void
  onShaPress: (sha: string) => void
  onRefHighlight: (sha: string) => void
  onToggleRefsExpand: (sha: string) => void
  onColFitPress: (colId: ColId | 'graph') => void
  onLoadOlder: () => void
  onLoadNewer: () => void
}

/** Grid template of the table row: refs | graph | message | author | datetime | sha | changes. */
function gridTemplate(widths: Record<ColId, number | null>, graphWidth: number): string {
  const cell = (value: number | null, grow: boolean): string => (value === null || grow ? 'minmax(0, 1fr)' : `${value}px`)
  return [
    cell(widths.refs, false),
    `${graphWidth}px`,
    cell(widths.message, true),
    cell(widths.author, false),
    cell(widths.datetime, false),
    cell(widths.sha, false),
    cell(widths.changes, false)
  ].join(' ')
}

/** Scene row of one glyph line (the scene and line arrays share the index). */
function sceneRowOf(scene: Scene, index: number): SceneRow {
  return scene.rows[index]
}

/**
 * Commit table: header (fit gestures) + glyph lines + paging footer.
 */
export function CommitTable(props: CommitTableProps) {
  const template = { gridTemplateColumns: gridTemplate(props.widths, props.graphWidth) }
  if (props.loading) {
    return <div className="table-state">{props.labels.loading}</div>
  }
  if (props.empty) {
    return (
      <div className="table-state">
        <strong>{props.emptyTitle}</strong>
        <span>{props.emptyDesc}</span>
      </div>
    )
  }
  return (
    <div className="commit-table">
      <div className="table-head" style={template}>
        {(['refs', 'graph', 'message', 'author', 'datetime', 'sha', 'changes'] as const).map((col) => (
          <button
            key={col}
            type="button"
            className="col-name"
            title={col === 'graph' ? props.labels.laneTier : props.labels.colFit}
            onClick={() => props.onColFitPress(col)}
          >
            {props.labels.columns[col]}
          </button>
        ))}
      </div>
      {props.lines.map((line, index) => {
        if (line.kind === 'elbow') {
          // Elbow line: the same grid skeleton; only the graph cell paints
          return (
            <div key={`elbow-${index}`} className="table-row elbow" style={template}>
              <span />
              <span className="graph-cell">
                <GraphCell row={sceneRowOf(props.scene, index)} width={props.graphWidth} />
              </span>
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
          )
        }
        const row = props.rowsBySha.get(line.sha ?? '')
        if (!row) {
          return null
        }
        const refs = props.refsViewOf(row)
        const selected = props.selectedSha === row.sha
        const highlighted = props.highlightSha === row.sha
        const expanded = props.expandedRefsSha === row.sha
        const className = `table-row${selected ? ' selected' : ''}${highlighted ? ' highlighted' : ''}${row.isHead ? ' head-row' : ''}`
        return (
          <div key={`row-${row.sha}`} className="table-row-group">
            <div className={className} style={template}>
              <span className="refs-cell">
                <RefsCell
                  isWip={row.kind === 'wip'}
                  primary={refs.primary}
                  primaryLabel={refs.label}
                  extra={refs.extra}
                  worktree={row.worktree}
                  aheadBehind={refs.aheadBehind}
                  wipBadge={props.labels.wipBadge}
                  refsMoreLabel={props.labels.refsMore}
                  worktreeLabel={props.labels.worktree}
                  onBadgePress={() => props.onRefHighlight(row.sha)}
                  onMorePress={() => props.onToggleRefsExpand(row.sha)}
                  onWorktreePress={() => props.onShaPress(row.sha)}
                />
              </span>
              <span className="graph-cell">
                <GraphCell row={sceneRowOf(props.scene, index)} width={props.graphWidth} />
              </span>
              <button type="button" className="message-cell" title={row.message} onClick={() => props.onRowSelect(row.sha)}>
                {row.message}
              </button>
              <span className="author-cell" title={row.author}>
                {row.author}
              </span>
              <span className="datetime-cell">{row.datetime || '–'}</span>
              <button type="button" className="sha-cell" onClick={() => props.onShaPress(row.sha)}>
                {row.sha === 'WIP' ? 'WIP' : row.sha.slice(0, 7)}
              </button>
              <span className="changes-cell">{row.files ?? ''}</span>
            </div>
            {expanded ? (
              <div className="refs-expanded">
                {props.expandedRefsOf(row).map((ref) => (
                  <button
                    key={ref.label}
                    type="button"
                    className={`expanded-ref tone-${ref.tone}`}
                    title={ref.label}
                    onClick={() => {
                      props.onRefHighlight(row.sha)
                      props.onToggleRefsExpand(row.sha)
                    }}
                  >
                    <span className="ref-dot">●</span>
                    {ref.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )
      })}
      {props.hasNewer || props.hasMore ? (
        <div className="paging">
          {props.hasNewer ? (
            <button type="button" disabled={props.loadingMore} onClick={props.onLoadNewer}>
              {props.labels.loadNewer}
            </button>
          ) : null}
          {props.hasMore ? (
            <button type="button" disabled={props.loadingMore} onClick={props.onLoadOlder}>
              {props.labels.loadOlder}
            </button>
          ) : null}
          {props.loadingMore ? <span className="muted">{props.labels.loading}</span> : null}
        </div>
      ) : null}
    </div>
  )
}
