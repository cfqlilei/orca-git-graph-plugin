import { CloudDownload, Folder, FolderGit2, GitBranch, RefreshCw, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import type { RepoInfo } from '../protocol'
import type { PanelController, PickerRequest } from './controller.mjs'
import { filterOptions } from '../logic/option-filter.mjs'
import { SearchSelect } from './SearchSelect'

/** Toolbar props. */
export interface RepoBarProps {
  bot: import('../state/store.mjs').PanelState['bot']
  workspaceId: string | null
  loadTargetPage: PanelController['loadTargetPage']
  onTargetChange: PanelController['selectTarget']
  locale: string
  repos: RepoInfo[]
  loadRepoPage: PanelController['loadRepoPage']
  loadBranchPage: PanelController['loadBranchPage']
  repoKey: string | null
  branches: Array<{ name: string; isHead: boolean }>
  branchFilter: string
  hasHead: boolean
  loading: boolean
  busyReason: string | null
  fetchRepositorySupported: boolean
  /** Whether the host offers the write surface; without it the fetch button stays disabled. */
  fetchEnabled: boolean
  search: string
  labels: {
    project: string
    projectLabel: string
    mainTarget: string
    rootRepoLabel: string
    chooseTarget: string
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
    fetchRepositoryUnsupported: string
    loading: string
    noReposTitle: string
  }
  repoLabelOf: (repo: { name: string; relPath: string }) => string
  onRepoChange: (repo: RepoInfo) => void
  onBranchChange: (branch: string) => void
  onRefresh: () => void
  onFetch: () => void
  onSearchChange: (value: string) => void
}

function ToolbarButton({ label, reason, onClick, className = '', children }: {
  label: string
  reason: string | null
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  const tipId = useId()
  const [visible, setVisible] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function hide() {
    window.clearTimeout(timer.current)
    setVisible(false)
  }

  return (
    <span
      className="toolbar-action"
      onPointerEnter={() => {
        timer.current = window.setTimeout(() => setVisible(true), 500)
      }}
      onPointerLeave={hide}
      onPointerCancel={hide}
    >
      <button
        type="button"
        className={`icon-button ${className}`}
        aria-label={label}
        aria-describedby={visible ? tipId : undefined}
        disabled={reason !== null}
        onClick={onClick}
      >
        {children}
      </button>
      {visible && <span id={tipId} role="tooltip">{label}{reason && ` · ${reason}`}</span>}
    </span>
  )
}

export function RepoBar(props: RepoBarProps) {
  const selection = props.repoKey
  const current = props.repos.find(repo => repo.key === selection)
  const { bot, workspaceId } = props
  const tree = bot?.targets.find(item => item.workspaceId === workspaceId)
  const showTargets = bot && !bot.boundWorkspaceId && bot.targets.length > (tree ? 1 : 0)
  const repoBadges = (repo?: RepoInfo) => repo?.relPath === '' ? [props.labels.rootRepoLabel] : []
  const targetBadges = []
  if (tree && tree.projectId === bot?.defaultProjectId) targetBadges.push(props.labels.projectLabel)
  if (tree?.isMainWorktree) targetBadges.push(props.labels.mainTarget)
  const repoLabel = current ? props.repoLabelOf(current) : ''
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
  const refreshReason = props.loading ? props.labels.loading : null
  const fetchReason = props.busyReason ?? refreshReason ?? (
    props.repoKey === null ? props.labels.noReposTitle
      : !props.fetchEnabled ? props.labels.writeUnsupported
      : props.repoKey !== '' && !props.fetchRepositorySupported ? props.labels.fetchRepositoryUnsupported
      : null
  )
  return (
    <div className={bot ? 'toolbar bot-toolbar' : 'toolbar'}>
      <SearchSelect
        className="repo-picker"
        icon={FolderGit2}
        ariaLabel={props.labels.repoSelect}
        value={selection}
        disabled={props.loading || props.repos.length === 0 || !!(bot && props.busyReason)}
        valueLabel={repoLabel}
        valueBadges={repoBadges(current)}
        loadPage={async request => {
          const { repos, ...page } = await props.loadRepoPage(request)
          return { ...page, items: repos.map(repo => ({ value: repo.key, label: props.repoLabelOf(repo), badges: repoBadges(repo), repo })) }
        }}
        labels={pickerLabels}
        onChange={(key, option) => {
          if (!option.repo || key === selection) return
          props.onRepoChange(option.repo)
        }}
      />
      <ToolbarButton className="fetch-button" label={props.labels.fetchButton} reason={fetchReason} onClick={props.onFetch}>
        <CloudDownload />
      </ToolbarButton>
      <ToolbarButton label={props.labels.refresh} reason={refreshReason} onClick={props.onRefresh}>
        <RefreshCw />
      </ToolbarButton>
      {showTargets && (
        <SearchSelect
          className="project-picker"
          icon={Folder}
          ariaLabel={props.labels.project}
          value={workspaceId}
          valueBadges={targetBadges}
          valueLabel={tree ? tree.projectName + ' / ' + tree.displayName : props.labels.chooseTarget}
          disabled={props.loading || !!props.busyReason}
          labels={pickerLabels}
          loadPage={props.loadTargetPage}
          onChange={id => void props.onTargetChange(id)}
        />
      )}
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
