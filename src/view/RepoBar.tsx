// CMP-001 RepoBar: repository and branch pickers (searchable SearchSelect dropdowns), refresh,
// search with the Aa/.* toggles, the column-width preset and the columns-menu trigger (the
// components toolbar's control set). The trigger opens the same menu as the table header context
// menu, so the column toggle also has a keyboard path (DP-20261130-03 REQ-004).
import type { ChangeEvent } from 'react'
import { SearchSelect } from './SearchSelect'

/** Toolbar props. */
export interface RepoBarProps {
  locale: string
  repos: Array<{ key: string; name: string; relPath: string }>
  repoKey: string | null
  branches: Array<{ name: string; isHead: boolean }>
  branchFilter: string
  loading: boolean
  /** One repository/branch write action in flight: the fetch button disables and spins. */
  actionBusy: boolean
  /** Whether the host offers the write surface; without it the fetch button stays disabled. */
  fetchEnabled: boolean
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
    optionSearchPlaceholder: string
    optionNoMatch: string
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
    fetchButton: string
    writeUnsupported: string
    /** Tooltip when a nested repository is selected: write actions need the workspace root. */
    fetchRootOnly: string
  }
  repoLabelOf: (repo: { name: string; relPath: string }) => string
  onRepoChange: (key: string) => void
  onBranchChange: (branch: string) => void
  onRefresh: () => void
  /** Fetch the workspace root repository. */
  onFetch: () => void
  onSearchChange: (value: string) => void
  onCaseToggle: () => void
  onRegexToggle: () => void
  onWidthPresetChange: (preset: string) => void
  onResetWidths: () => void
  /** Columns-menu request anchored under the trigger (viewport coordinates). */
  onColumnsMenu: (x: number, y: number) => void
}

/** Fetch glyph: a download arrow onto a baseline, independent of the system font. */
function FetchIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 2v8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M4.5 7.5 8 11l3.5-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M2.5 13.5h11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** Branch picker options: the two fixed scopes first, then every loaded branch (HEAD marked). */
function branchOptionsOf(branches: Array<{ name: string; isHead: boolean }>, labels: RepoBarProps['labels']) {
  return [
    { value: 'all', label: labels.branchAll },
    { value: 'current', label: labels.branchCurrent },
    ...branches.map((branch) => ({
      value: branch.name,
      label: branch.isHead ? `${branch.name} · HEAD` : branch.name
    }))
  ]
}

/**
 * Toolbar: repo/branch pickers, refresh, search and mode toggles (the width preset stays a native
 * control, so its keyboard and screen-reader behaviour is the platform's).
 */
export function RepoBar(props: RepoBarProps) {
  /** Picker labels shared by both searchable dropdowns. */
  const pickerLabels = {
    placeholder: props.labels.optionSearchPlaceholder,
    noMatch: props.labels.optionNoMatch
  }
  return (
    <div className="toolbar">
      <SearchSelect
        className="repo-picker"
        ariaLabel={props.labels.repoSelect}
        value={props.repoKey}
        disabled={props.loading || props.repos.length === 0}
        options={props.repos.map((repo) => ({ value: repo.key, label: props.repoLabelOf(repo) }))}
        labels={pickerLabels}
        onChange={(key) => props.onRepoChange(key)}
      />
      <SearchSelect
        className="branch-picker"
        ariaLabel={props.labels.branchSelect}
        value={props.branchFilter}
        disabled={props.loading || props.branches.length === 0}
        options={branchOptionsOf(props.branches, props.labels)}
        labels={pickerLabels}
        onChange={(branch) => props.onBranchChange(branch)}
      />
      {/* Write actions need the workspace root repository: a nested selection disables the button
          and explains why through its tooltip. */}
      <button
        type="button"
        className={props.actionBusy ? 'icon-button fetch-button spinning' : 'icon-button fetch-button'}
        title={
          !props.fetchEnabled
            ? props.labels.writeUnsupported
            : props.repoKey !== null && props.repoKey !== ''
              ? props.labels.fetchRootOnly
              : props.labels.fetchButton
        }
        aria-label={props.labels.fetchButton}
        disabled={props.loading || props.actionBusy || props.repoKey !== '' || !props.fetchEnabled}
        onClick={props.onFetch}
      >
        <FetchIcon />
      </button>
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
