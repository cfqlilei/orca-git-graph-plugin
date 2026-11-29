// CMP-001 RepoBar: upper-region toolbar — repository dropdown > branch dropdown > refresh button; search box with Aa/.* toggles and column-width preset on the right.
import { Button, IconButton, Input, Row, Select, Separator } from 'orca'
import type { RepoInfo } from '../protocol'
import { repoOptionLabel, stringsFor } from '../i18n.mjs'
import type { WidthPreset } from './GraphTable'

/** Select option value standing for the root repository (its real key is '', which options refuse). */
export const ROOT_REPO_SELECT_VALUE = '.'

/** RepoBar props. */
export interface RepoBarProps {
  /** Host UI language (resolved by the panel; components never read env). */
  locale: string
  /** Repository list (repos.scan result). */
  repos: RepoInfo[]
  /** Currently selected repository key. */
  repoKey: string | null
  /** Switch repository. */
  onRepoChange: (key: string) => void
  /** Branch list (branches.list result). */
  branches: Array<{ name: string; isHead: boolean }>
  /** Branch filter value: 'all' / 'current' / a branch name. */
  branchFilter: string
  /** Switch branch (locates the branch tip and highlights it). */
  onBranchChange: (branch: string) => void
  /** Data loading (dropdowns and refresh disabled). */
  loading: boolean
  /** Manual refresh. */
  onRefresh: () => void
  /** Search keyword. */
  search: string
  onSearchChange: (value: string) => void
  /** Invalid search (regex compile failure): red-border notice and no request sent. */
  searchInvalid: boolean
  /** Case-sensitivity toggle. */
  caseSensitive: boolean
  onCaseToggle: () => void
  /** Regex-mode toggle. */
  regexOn: boolean
  onRegexToggle: () => void
  /** Column-width preset (D-009: drag becomes presets). */
  widthPreset: WidthPreset
  onWidthPresetChange: (preset: WidthPreset) => void
}

/**
 * Toolbar component: repository/branch/refresh from the left; search and mode toggles from the right.
 */
export function RepoBar(props: RepoBarProps) {
  const t = stringsFor(props.locale)
  // The root repository's key is '' (its path inside the workspace), which a Select option value
  // may not be; the dropdown carries '.' for it and maps back on change (the data plane keeps '').
  const selectValueOf = (key: string): string => (key === '' ? ROOT_REPO_SELECT_VALUE : key)
  const repoOptions = props.repos.map((repo) => ({
    value: selectValueOf(repo.key),
    label: repoOptionLabel(props.locale, repo.name, repo.relPath)
  }))
  const branchOptions = [
    { value: 'all', label: t.ui.branchAll },
    { value: 'current', label: t.ui.branchCurrent },
    ...props.branches.map((branch) => ({
      value: branch.name,
      label: branch.isHead ? `${branch.name} · HEAD` : branch.name
    }))
  ]
  const widthOptions = [
    { value: 'compact', label: t.ui.widthCompact },
    { value: 'normal', label: t.ui.widthNormal },
    { value: 'wide', label: t.ui.widthWide }
  ]
  return (
    <Row gap="sm" align="center" wrap={true}>
      <Select
        label={t.ui.repoSelectLabel}
        labelHidden
        value={props.repoKey === null ? undefined : selectValueOf(props.repoKey)}
        options={repoOptions}
        disabled={props.loading || props.repos.length === 0}
        onChange={(value) => props.onRepoChange(value === ROOT_REPO_SELECT_VALUE ? '' : value)}
      />
      <Select
        label={t.ui.branchSelectLabel}
        labelHidden
        value={props.branchFilter}
        options={branchOptions}
        disabled={props.loading || props.branches.length === 0}
        onChange={props.onBranchChange}
      />
      <IconButton
        icon="refresh"
        label={t.ui.refreshLabel}
        tooltip={t.ui.refreshTooltip}
        variant="ghost"
        disabled={props.loading}
        onPress={props.onRefresh}
      />
      <Separator orientation="vertical" />
      <Input
        label={t.ui.searchLabel}
        labelHidden
        type="search"
        placeholder={t.ui.searchPlaceholder}
        value={props.search}
        invalid={props.searchInvalid}
        disabled={false}
        onChange={props.onSearchChange}
      />
      <Button
        variant={props.caseSensitive ? 'solid' : 'outline'}
        size="xs"
        disabled={false}
        onPress={props.onCaseToggle}
      >
        {t.ui.caseToggle}
      </Button>
      <Button
        variant={props.regexOn ? 'solid' : 'outline'}
        size="xs"
        disabled={false}
        onPress={props.onRegexToggle}
      >
        {t.ui.regexToggle}
      </Button>
      <Select
        label={t.ui.widthPresetLabel}
        labelHidden
        value={props.widthPreset}
        options={widthOptions}
        disabled={false}
        onChange={(value) => props.onWidthPresetChange(value as WidthPreset)}
      />
    </Row>
  )
}
