// CMP-002 GraphTable：上区七列提交表（日期时间/分支标记/图形/提交信息/作者/变更/SHA）。
// E-04/D-006 调整：组件面板无 DOM/SVG 与滚动位置反馈 → 图形列为定宽 lane 字形列，
// 整页渲染 + 「加载更多」按钮翻页（宿主 Table 组件单元格仅标量，无法承载图形列，故页面专用自绘）。
import { Badge, Box, Button, EmptyState, Row, Spinner, Text } from 'orca'
import type { CommitRow } from '../protocol'
import { stringsFor } from '../i18n.mjs'
import type { Strings } from '../i18n.mjs'
import type { GlyphLine } from '../logic/lane-layout.mjs'
import { LANE_SLOT_PX, LaneGlyph } from './LaneGlyph'

/** 固定列宽基准（px）：日期时间/分支标记/提交信息/作者/变更/SHA；图形列随 lane 数动态。 */
const COL_DATETIME = 92
const COL_REFS = 150
const COL_MESSAGE = 240
const COL_AUTHOR = 96
const COL_CHANGES = 76
const COL_SHA = 72

/** 列宽预设档位（宿主面板无拖拽事件，拖拽调节改为预设档位，D-009；atom persist 记忆）。 */
export type WidthPreset = 'compact' | 'normal' | 'wide'

/** 预设 → 缩放系数。 */
export const WIDTH_PRESETS: Record<WidthPreset, number> = {
  compact: 0.85,
  normal: 1,
  wide: 1.25
}

/** 单列最小宽度（px，紧凑档即下限，对应原「最小宽度约束」语义）。 */
export const MIN_COL_PX = 48

/** 基准列宽 × 预设缩放，取整并钳制最小宽度。 */
export function scalePx(base: number, scale: number): number {
  return Math.max(MIN_COL_PX, Math.round(base * scale))
}

/** 行视图模型：commit 行与 WIP 虚拟行统一形态。 */
export interface TableRowVM {
  kind: 'commit' | 'wip'
  sha: string
  /** 显示名 MM-DD HH:mm；WIP 行为空。 */
  datetime: string
  /** 原始 refs 装饰（'HEAD -> x' / 远端 / 'tag: x'）。 */
  refs: string[]
  message: string
  author: string
  files: number
  add: number
  mod: number
  del: number
  /** 是否 HEAD 提交行（左侧竖条标记）。 */
  isHead: boolean
  /** 领先上游提交数（无上游为 null）。 */
  ahead: number | null
  /** 落后上游提交数。 */
  behind: number | null
}

/** GraphTable 入参。 */
export interface GraphTableProps {
  /** 宿主 UI 语言（面板解析后下发，组件不读 env）。 */
  locale: string
  /** 字形行序列（commit/wip/elbow 交错）。 */
  lines: GlyphLine[]
  /** sha → 行视图模型。 */
  rowsBySha: Map<string, TableRowVM>
  /** 图形列 lane 数（决定列宽）。 */
  laneCount: number
  /** 当前选中行 sha。 */
  selectedSha: string | null
  /** 分支定位高亮行 sha。 */
  highlightSha: string | null
  /** 行选中（联动下区，P4 记录状态）。 */
  onRowSelect: (sha: string) => void
  /** SHA 点击（宿主无剪贴板，改为展示完整 SHA，E-05）。 */
  onShaPress: (sha: string) => void
  /** 列宽预设缩放系数（1 为标准档）。 */
  widthScale: number
  /** 初始加载中。 */
  loading: boolean
  /** 无提交（空仓/空分支/搜索无结果）。 */
  empty: boolean
  /** 空态标题/描述（搜索无结果与空仓区分文案）。 */
  emptyTitle: string
  emptyDesc: string
  /** 还有更早的提交（下一页）。 */
  hasMore: boolean
  /** 存在更新的提交（上一页，翻页窗口浏览）。 */
  hasNewer: boolean
  /** 翻页加载中。 */
  loadingMore: boolean
  /** 加载更早一页。 */
  onLoadMore: () => void
  /** 加载更新一页。 */
  onLoadNewer: () => void
}

/** 单个 ref 徽章视图。 */
interface RefBadgeVM {
  label: string
  tone: 'accent' | 'neutral' | 'success' | 'warning'
}

/**
 * refs 装饰分类：本地分支 accent / 远端 neutral / tag success / HEAD warning。
 * worker 已把 'HEAD -> x' 展开为整体 + 分支名，此处跳过与箭头形式重复的裸分支名。
 */
export function classifyRefs(refs: string[], t: Strings): RefBadgeVM[] {
  const arrowBranch = refs.find((ref) => ref.startsWith('HEAD -> '))?.slice(8)
  const out: RefBadgeVM[] = []
  for (const ref of refs) {
    if (ref.startsWith('tag: ')) {
      out.push({ label: ref.slice(5), tone: 'success' })
    } else if (ref.startsWith('HEAD -> ')) {
      out.push({ label: ref.slice(8), tone: 'accent' })
      out.push({ label: t.ui.headBadge, tone: 'warning' })
    } else if (ref === 'HEAD') {
      out.push({ label: t.ui.headBadge, tone: 'warning' })
    } else if (ref === arrowBranch) {
      continue
    } else if (ref.includes('/')) {
      out.push({ label: ref, tone: 'neutral' })
    } else {
      out.push({ label: ref, tone: 'accent' })
    }
  }
  return out
}

/** ISO 严格时间 → 'MM-DD HH:mm' 短显示。 */
export function formatDatetime(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : iso
}

/** CommitRow → 行视图模型（ahead/behind 由调用方补）。 */
export function commitToVM(commit: CommitRow): TableRowVM {
  return {
    kind: 'commit',
    sha: commit.sha,
    datetime: formatDatetime(commit.date),
    refs: commit.refs,
    message: commit.message,
    author: commit.author,
    files: commit.files,
    add: commit.add,
    mod: commit.mod,
    del: commit.del,
    isHead: false,
    ahead: null,
    behind: null
  }
}

/** 变更迷你条形图：files 数 + 增/改/删三段比例条。 */
function ChangesBar(props: { files: number; add: number; mod: number; del: number }) {
  const { files, add, mod, del } = props
  const max = Math.max(add, mod, del, 1)
  const seg = (n: number, tone: 'success' | 'warning' | 'danger') =>
    n > 0 ? (
      <Box key={tone} width={Math.max(2, Math.round((n / max) * 30))} height={4} radius="full" background={tone} shrink={false} />
    ) : null
  return (
    <Box direction="row" align="center" gap="xs" shrink={false}>
      <Text size="xs" muted>
        {files}
      </Text>
      <Box direction="row" align="center" gap="none" shrink={false}>
        {seg(add, 'success')}
        {seg(mod, 'warning')}
        {seg(del, 'danger')}
      </Box>
    </Box>
  )
}

/** ahead/behind 徽标对（跟随当前分支行与 WIP 行）。 */
function AheadBehind(props: { ahead: number | null; behind: number | null; t: Strings }) {
  const { ahead, behind, t } = props
  return (
    <Box direction="row" align="center" gap="xs" shrink={false}>
      {ahead !== null && ahead > 0 ? <Badge tone="accent">{`${t.ui.aheadPrefix}${ahead}`}</Badge> : null}
      {behind !== null && behind > 0 ? <Badge tone="neutral">{`${t.ui.behindPrefix}${behind}`}</Badge> : null}
    </Box>
  )
}

/**
 * 七列提交表：表头 + 字形行序列 + 加载更多。
 */
export function GraphTable(props: GraphTableProps) {
  const t = stringsFor(props.locale)
  // 预设缩放后的实际列宽（所有列统一走 colW，保证档位切换整表一致）
  const colW = (base: number): number => scalePx(base, props.widthScale)
  const graphWidth = props.laneCount * LANE_SLOT_PX + 8
  if (props.loading) {
    return (
      <Row gap="xs" align="center">
        <Spinner label={t.ui.loading} />
        <Text muted size="xs">
          {t.ui.loading}
        </Text>
      </Row>
    )
  }
  if (props.empty) {
    return (
      <EmptyState
        icon="branch"
        title={props.emptyTitle}
        description={props.emptyDesc}
      />
    )
  }
  const header = (
    <Box direction="row" align="center" height={24} background="muted" shrink={false}>
      <Box width={2} height={24} shrink={false} />
      <Box direction="row" align="center" paddingX="sm" shrink={false}>
        <Box width={colW(COL_DATETIME)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.datetime}</Text>
        </Box>
        <Box width={colW(COL_REFS)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.refs}</Text>
        </Box>
        <Box width={graphWidth} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.graph}</Text>
        </Box>
        <Box width={colW(COL_MESSAGE)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.message}</Text>
        </Box>
        <Box width={colW(COL_AUTHOR)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.author}</Text>
        </Box>
        <Box width={colW(COL_CHANGES)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.changes}</Text>
        </Box>
      </Box>
      <Box direction="row" align="center" paddingX="sm" shrink={false}>
        <Box width={colW(COL_SHA)} shrink={false}>
          <Text size="xs" weight="semibold" muted>{t.columns.sha}</Text>
        </Box>
      </Box>
    </Box>
  )
  return (
    <Box direction="column" gap="none" scroll="x" grow>
      {header}
      {props.lines.map((line, index) => {
        if (line.kind === 'elbow') {
          // 肘形线：不可交互，与提交行同列宽（含 Button 左右内边距对齐）
          return (
            <Box key={`elbow-${index}`} direction="row" align="center" height={24} shrink={false}>
              <Box width={2} height={24} shrink={false} />
              <Box direction="row" align="center" paddingX="sm" shrink={false}>
                <Box width={colW(COL_DATETIME)} shrink={false} />
                <Box width={colW(COL_REFS)} shrink={false} />
                <Box width={graphWidth} shrink={false}>
                  <LaneGlyph slots={line.slots} />
                </Box>
              </Box>
            </Box>
          )
        }
        const row = props.rowsBySha.get(line.sha ?? '')
        if (!row) {
          return null
        }
        const selected = props.selectedSha === row.sha
        const highlighted = props.highlightSha === row.sha
        const badges = classifyRefs(row.refs, t)
        return (
          <Box
            key={row.sha}
            direction="row"
            align="center"
            height={24}
            background={selected ? 'accent' : highlighted ? 'warning' : 'none'}
            shrink={false}
          >
            {/* HEAD 行左侧竖条标记 */}
            <Box width={2} height={24} background={row.isHead ? 'accent' : 'none'} shrink={false} />
            {/* 行主体：纯 Box 列布局（E-07：Button 子节点仅限文本，整行按压不可行，选中改为点 SHA 短码） */}
            <Box direction="row" align="center" gap="none" paddingX="sm" shrink={false}>
              <Box width={colW(COL_DATETIME)} shrink={false}>
                <Text size="xs" muted>{row.datetime || '–'}</Text>
              </Box>
              <Box width={colW(COL_REFS)} direction="row" align="center" gap="xs" shrink={false}>
                {row.kind === 'wip' ? <Badge tone="warning">{t.ui.wipBadge}</Badge> : null}
                {badges.slice(0, 2).map((badge, i) => (
                  <Badge key={`${badge.label}-${i}`} tone={badge.tone}>
                    {badge.label}
                  </Badge>
                ))}
                <AheadBehind ahead={row.ahead} behind={row.behind} t={t} />
              </Box>
              <Box width={graphWidth} shrink={false}>
                <LaneGlyph slots={line.slots} />
              </Box>
              <Box width={colW(COL_MESSAGE)} shrink={false}>
                <Text size="xs" weight={row.isHead ? 'semibold' : 'regular'} truncate>{row.message}</Text>
              </Box>
              <Box width={colW(COL_AUTHOR)} shrink={false}>
                <Text size="xs" muted truncate>{row.author}</Text>
              </Box>
              <Box width={colW(COL_CHANGES)} shrink={false}>
                <ChangesBar files={row.files} add={row.add} mod={row.mod} del={row.del} />
              </Box>
            </Box>
            {/* SHA 短码：点按选中该行并展示完整 SHA（宿主面板无剪贴板，E-05；Button 子节点仅文本，E-07） */}
            <Box width={colW(COL_SHA)} shrink={false}>
              <Button variant="ghost" size="xs" disabled={false} onPress={() => props.onShaPress(row.sha)}>
                {row.sha === 'WIP' ? 'WIP' : row.sha.slice(0, 7)}
              </Button>
            </Box>
          </Box>
        )
      })}
      {props.hasNewer || props.hasMore ? (
        <Box direction="row" align="center" gap="xs" paddingX="sm" shrink={false}>
          {props.hasNewer ? (
            <Button variant="outline" size="xs" disabled={props.loadingMore} onPress={props.onLoadNewer}>
              {t.ui.loadNewer}
            </Button>
          ) : null}
          {props.hasMore ? (
            <Button variant="outline" size="xs" disabled={props.loadingMore} onPress={props.onLoadMore}>
              {t.ui.loadOlder}
            </Button>
          ) : null}
          {props.loadingMore ? <Spinner label={t.ui.loading} /> : null}
        </Box>
      ) : null}
    </Box>
  )
}
