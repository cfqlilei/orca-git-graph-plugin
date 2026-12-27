import { CloudDownload, FolderGit2, GitBranch, RefreshCw, Search } from 'lucide-react'
import type { ChangeEvent } from 'react'
import type { RepoInfo } from '../protocol'
import type { PanelController, PickerRequest } from './controller.mjs'
import { filterOptions } from '../logic/option-filter.mjs'
import { SearchSelect } from './SearchSelect'

/** Toolbar props. */
export interface RepoBarProps {
  locale: string
  repos: RepoInfo[]
  loadRepoPage: PanelController['loadRepoPage']
  loadBranchPage: PanelController['loadBranchPage']
  repoKey: string | null
  branches: Array<{ name: string; isHead: boolean }>
  branchFilter: string
  hasHead: boolean
  loading: boolean
  /** One repository/branch write action in flight: the fetch button disables and spins. */
  actionBusy: boolean
  /** Whether the host offers the write surface; without it the fetch button stays disabled. */
  fetchEnabled: boolean
  search: string
  labels: {
    repoSelect: string
    branchSelect: string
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
  onRepoChange: (repo: RepoInfo) => void
  onBranchChange: (branch: string) => void
  onRefresh: () => void
  /** Fetch the workspace root repository. */
  onFetch: () => void
  onSearchChange: (value: string) => void
}

export function RepoBar(props: RepoBarProps) {
  const current = props.repos.find(repo => repo.key === props.repoKey)
  const head = { value: 'HEAD', label: props.labels.branchCurrent }

  async function branchPage(request: PickerRequest) {
    const prefix = filterOptions([head], request.query).length
    const { selected, ...rest } = request
    const first = prefix === 1 && request.offset === 0
    const { branches, total, revision, offset } = await props.loadBranchPage({
      ...rest,
      ...(selected && selected !== 'HEAD' ? { selected } : {}),
      offset: Math.max(0, request.offset - prefix),
      limit: Math.max(1, request.limit - Number(first))
    })
    const items = branches.map(branch => ({
      value: branch.name, label: branch.isHead ? branch.name + ' · HEAD' : branch.name
    }))
    if (first && offset === 0) items.unshift(head)
    return {
      items: items.slice(0, request.limit), revision, total: total + prefix,
      offset: first && offset === 0 ? 0 : offset + prefix
    }
  }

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
        valueLabel={current ? props.repoLabelOf(current) : ''}
        loadPage={async request => {
          const { repos, ...page } = await props.loadRepoPage(request)
          return { ...page, items: repos.map(repo => ({ value: repo.key, label: props.repoLabelOf(repo), repo })) }
        }}
        labels={pickerLabels}
        onChange={(key, option) => {
          if (key !== props.repoKey && option.repo) props.onRepoChange(option.repo)
        }}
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
      <SearchSelect
        key={props.repoKey}
        className="branch-picker"
        icon={GitBranch}
        ariaLabel={props.labels.branchSelect}
        value={props.branchFilter}
        disabled={props.loading || (props.branches.length === 0 && !props.hasHead)}
        valueLabel={props.branchFilter === 'HEAD' ? head.label : props.branchFilter}
        loadPage={branchPage}
        labels={pickerLabels}
        onChange={(branch) => props.onBranchChange(branch)}
      />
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
