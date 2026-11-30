// CMP-001 RepoBar: repository and branch dropdowns, refresh, search with the Aa/.* toggles, the
// column-width preset and the columns-menu trigger (the components toolbar's control set, now
// native form elements). The trigger opens the same menu as the table header context menu, so the
// column toggle also has a keyboard path (DP-20261130-03 REQ-004).
import type { ChangeEvent } from 'react'

/** Toolbar props. */
export interface RepoBarProps {
  locale: string
  repos: Array<{ key: string; name: string; relPath: string }>
  repoKey: string | null
  branches: Array<{ name: string; isHead: boolean }>
  branchFilter: string
  loading: boolean
  search: string
  searchInvalid: boolean
  caseSensitive: boolean
  regexOn: boolean
  widthPreset: string
  labels: {
    repoSelect: string
    branchSelect: string
    branchAll: string
    branchCurrent: string
    refresh: string
    searchLabel: string
    searchPlaceholder: string
    caseToggle: string
    caseToggleLabel: string
    regexToggle: string
    regexToggleLabel: string
    widthPreset: string
    widthCompact: string
    widthNormal: string
    widthWide: string
    resetWidths: string
    columnsMenu: string
  }
  repoLabelOf: (repo: { name: string; relPath: string }) => string
  onRepoChange: (key: string) => void
  onBranchChange: (branch: string) => void
  onRefresh: () => void
  onSearchChange: (value: string) => void
  onCaseToggle: () => void
  onRegexToggle: () => void
  onWidthPresetChange: (preset: string) => void
  onResetWidths: () => void
  /** Columns-menu request anchored under the trigger (viewport coordinates). */
  onColumnsMenu: (x: number, y: number) => void
}

/** Select option value standing for the root repository (its real key is '', which a select refuses). */
export const ROOT_REPO_SELECT_VALUE = '.'

/**
 * Toolbar: repo/branch/refresh left, search and mode toggles right (native controls, so keyboard
 * and screen-reader behaviour is the platform's).
 */
export function RepoBar(props: RepoBarProps) {
  /** Root repo key '' rides as '.' through the select value and maps back on change. */
  const selectValueOf = (key: string): string => (key === '' ? ROOT_REPO_SELECT_VALUE : key)
  return (
    <div className="toolbar">
      <select
        aria-label={props.labels.repoSelect}
        value={props.repoKey === null ? '' : selectValueOf(props.repoKey)}
        disabled={props.loading || props.repos.length === 0}
        onChange={(event: ChangeEvent<HTMLSelectElement>) =>
          props.onRepoChange(event.target.value === ROOT_REPO_SELECT_VALUE ? '' : event.target.value)
        }
      >
        {props.repos.map((repo) => (
          <option key={repo.key} value={selectValueOf(repo.key)}>
            {props.repoLabelOf(repo)}
          </option>
        ))}
      </select>
      <select
        aria-label={props.labels.branchSelect}
        value={props.branchFilter}
        disabled={props.loading || props.branches.length === 0}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => props.onBranchChange(event.target.value)}
      >
        <option value="all">{props.labels.branchAll}</option>
        <option value="current">{props.labels.branchCurrent}</option>
        {props.branches.map((branch) => (
          <option key={branch.name} value={branch.name}>
            {branch.isHead ? `${branch.name} · HEAD` : branch.name}
          </option>
        ))}
      </select>
      <button type="button" className="icon-button" title={props.labels.refresh} aria-label={props.labels.refresh} disabled={props.loading} onClick={props.onRefresh}>
        ↻
      </button>
      <input
        type="search"
        className={props.searchInvalid ? 'search invalid' : 'search'}
        aria-label={props.labels.searchLabel}
        placeholder={props.labels.searchPlaceholder}
        value={props.search}
        onChange={(event: ChangeEvent<HTMLInputElement>) => props.onSearchChange(event.target.value)}
      />
      <button
        type="button"
        className={props.caseSensitive ? 'toggle active' : 'toggle'}
        title={props.labels.caseToggleLabel}
        aria-pressed={props.caseSensitive}
        onClick={props.onCaseToggle}
      >
        {props.labels.caseToggle}
      </button>
      <button
        type="button"
        className={props.regexOn ? 'toggle active' : 'toggle'}
        title={props.labels.regexToggleLabel}
        aria-pressed={props.regexOn}
        onClick={props.onRegexToggle}
      >
        {props.labels.regexToggle}
      </button>
      <select
        aria-label={props.labels.widthPreset}
        value={props.widthPreset}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => props.onWidthPresetChange(event.target.value)}
      >
        <option value="compact">{props.labels.widthCompact}</option>
        <option value="normal">{props.labels.widthNormal}</option>
        <option value="wide">{props.labels.widthWide}</option>
      </select>
      <button
        type="button"
        className="icon-button"
        title={props.labels.resetWidths}
        aria-label={props.labels.resetWidths}
        onClick={props.onResetWidths}
      >
        ⟲
      </button>
      {/* Keyboard-reachable twin of the header context menu (the same menu component) */}
      <button
        type="button"
        title={props.labels.columnsMenu}
        aria-label={props.labels.columnsMenu}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          props.onColumnsMenu(rect.left, rect.bottom + 4)
        }}
      >
        {props.labels.columnsMenu}
      </button>
    </div>
  )
}
