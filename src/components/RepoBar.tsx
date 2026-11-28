// CMP-001 RepoBar：上区工具栏——仓库下拉 > 分支下拉 > 刷新按钮，右起搜索框与 Aa/.* 开关、列宽预设。
import { Button, IconButton, Input, Row, Select, Separator } from 'orca'
import type { RepoInfo } from '../protocol'
import { UI_TEXT } from '../i18n-zh.mjs'
import type { WidthPreset } from './GraphTable'

/** RepoBar 入参。 */
export interface RepoBarProps {
  /** 仓库清单（repos.scan 结果）。 */
  repos: RepoInfo[]
  /** 当前选中仓库 key。 */
  repoKey: string | null
  /** 切换仓库。 */
  onRepoChange: (key: string) => void
  /** 分支清单（branches.list 结果）。 */
  branches: Array<{ name: string; isHead: boolean }>
  /** 分支过滤值：'all' / 'current' / 分支名。 */
  branchFilter: string
  /** 切换分支（定位到分支 tip 并高亮）。 */
  onBranchChange: (branch: string) => void
  /** 数据加载中（下拉与刷新禁用）。 */
  loading: boolean
  /** 手动刷新。 */
  onRefresh: () => void
  /** 搜索关键字。 */
  search: string
  onSearchChange: (value: string) => void
  /** 搜索非法（正则编译失败）：红框提示且不发请求。 */
  searchInvalid: boolean
  /** 大小写敏感开关。 */
  caseSensitive: boolean
  onCaseToggle: () => void
  /** 正则模式开关。 */
  regexOn: boolean
  onRegexToggle: () => void
  /** 列宽预设档位（D-009：拖拽改预设）。 */
  widthPreset: WidthPreset
  onWidthPresetChange: (preset: WidthPreset) => void
}

/**
 * 工具栏组件：左起仓库/分支/刷新，右起搜索与模式开关。
 */
export function RepoBar(props: RepoBarProps) {
  const repoOptions = props.repos.map((repo) => ({
    value: repo.key,
    label: repo.relPath === '' ? `${repo.name}${UI_TEXT.rootRepoSuffix}` : `${repo.name}（${repo.relPath}）`
  }))
  const branchOptions = [
    { value: 'all', label: UI_TEXT.branchAll },
    { value: 'current', label: UI_TEXT.branchCurrent },
    ...props.branches.map((branch) => ({
      value: branch.name,
      label: branch.isHead ? `${branch.name} · HEAD` : branch.name
    }))
  ]
  const widthOptions = [
    { value: 'compact', label: UI_TEXT.widthCompact },
    { value: 'normal', label: UI_TEXT.widthNormal },
    { value: 'wide', label: UI_TEXT.widthWide }
  ]
  return (
    <Row gap="sm" align="center" wrap={true}>
      <Select
        label={UI_TEXT.repoSelectLabel}
        labelHidden
        value={props.repoKey ?? undefined}
        options={repoOptions}
        disabled={props.loading || props.repos.length === 0}
        onChange={props.onRepoChange}
      />
      <Select
        label={UI_TEXT.branchSelectLabel}
        labelHidden
        value={props.branchFilter}
        options={branchOptions}
        disabled={props.loading || props.branches.length === 0}
        onChange={props.onBranchChange}
      />
      <IconButton
        icon="refresh"
        label={UI_TEXT.refreshLabel}
        tooltip={UI_TEXT.refreshTooltip}
        variant="ghost"
        disabled={props.loading}
        onPress={props.onRefresh}
      />
      <Separator orientation="vertical" />
      <Input
        label={UI_TEXT.searchLabel}
        labelHidden
        type="search"
        placeholder={UI_TEXT.searchPlaceholder}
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
        {UI_TEXT.caseToggle}
      </Button>
      <Button
        variant={props.regexOn ? 'solid' : 'outline'}
        size="xs"
        disabled={false}
        onPress={props.onRegexToggle}
      >
        {UI_TEXT.regexToggle}
      </Button>
      <Select
        label={UI_TEXT.widthPresetLabel}
        labelHidden
        value={props.widthPreset}
        options={widthOptions}
        disabled={false}
        onChange={(value) => props.onWidthPresetChange(value as WidthPreset)}
      />
    </Row>
  )
}
