import { CloudDownload, FolderGit2, GitBranch, RefreshCw, Search } from 'lucide-react'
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
        icon={FolderGit2}
        ariaLabel={props.labels.repoSelect}
        value={props.repoKey}
        disabled={props.loading || props.repos.length === 0}
        options={props.repos.map((repo) => ({ value: repo.key, label: props.repoLabelOf(repo) }))}
        labels={pickerLabels}
        onChange={(key) => props.onRepoChange(key)}
      />
      <SearchSelect
        className="branch-picker"
        icon={GitBranch}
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
        <CloudDownload />
      </button>
      <button type="button" className="icon-button" title={props.labels.refresh} aria-label={props.labels.refresh} disabled={props.loading} onClick={props.onRefresh}>
        <RefreshCw />
      </button>
      <label className="search-field">
        <Search />
        <input
          type="search"
          className="search"
          aria-label={props.labels.searchLabel}
          placeholder={props.labels.searchPlaceholder}
          value={props.search}
          onChange={(event: ChangeEvent<HTMLInputElement>) => props.onSearchChange(event.target.value)}
        />
      </label>
    </div>
  )
}
