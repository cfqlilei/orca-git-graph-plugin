// CMP-004 DiffViewer：hunk 分片渲染，side-by-side / inline 双模式（模式切换仅重排，不重取数据）。
// 行渲染窗口（E-06）：宿主组件树节点/字节有硬上限，diff 行按窗口展示，超出的经按钮续展。
import { Box, Button, Callout, EmptyState, Row, Spinner, Text } from 'orca'
import type { DiffHunk } from '../protocol'
import { alignHunkLines, flattenHunkLines, parseHunkHeader } from '../logic/diff-parse.mjs'
import type { AlignedRow, FlatRow } from '../logic/diff-parse.mjs'
import { rowsShownLine, stringsFor } from '../i18n.mjs'

/** diff 展示模式。 */
export type DiffMode = 'side-by-side' | 'inline'

/** diff 数据面状态（hunk 累积 + 分片游标）。 */
export interface DiffViewState {
  status: 'idle' | 'loading' | 'error' | 'ready'
  hunks: DiffHunk[]
  hasMore: boolean
  cursor: number | null
  truncated: boolean
  error: string | null
}

/** 行号列宽（px）。 */
const LINE_NO_PX = 38

/** DiffViewer 入参。 */
export interface DiffViewerProps {
  /** 宿主 UI 语言（面板解析后下发，组件不读 env）。 */
  locale: string
  state: DiffViewState
  mode: DiffMode
  /** 模式切换（面板持久化为用户偏好）。 */
  onModeChange: (mode: DiffMode) => void
  /** 行渲染窗口上限。 */
  rowCap: number
  /** 提升行窗口上限。 */
  onRaiseRows: () => void
  /** hunk 分片续取。 */
  onLoadMoreHunks: () => void
  /** 错误态重试。 */
  onRetry: () => void
}

/** hunk 头行号起算参数（非法头按 1 起算，纯展示降级不阻断）。 */
function startsOf(hunk: DiffHunk): { oldStart?: number; newStart?: number } {
  const range = parseHunkHeader(hunk.header)
  return range === null ? {} : { oldStart: range.oldStart, newStart: range.newStart }
}

/** side-by-side 单行：左旧右新两半，行号定宽列。 */
function SideRow(props: { row: AlignedRow }) {
  const { row } = props
  const oldTone = row.kind === 'ctx' ? undefined : row.kind === 'add' ? undefined : 'danger'
  const newTone = row.kind === 'ctx' ? undefined : row.kind === 'del' ? undefined : 'success'
  return (
    <Box direction="row" shrink={false} height={18}>
      <Box direction="row" align="center" gap="xs" grow shrink={false}>
        <Box width={LINE_NO_PX} shrink={false} align="end">
          <Text size="xs" muted>{row.oldLine === null ? '' : String(row.oldLine)}</Text>
        </Box>
        <Text size="xs" tone={oldTone} truncate>{row.oldText === null ? '' : row.oldText}</Text>
      </Box>
      <Box direction="row" align="center" gap="xs" grow shrink={false}>
        <Box width={LINE_NO_PX} shrink={false} align="end">
          <Text size="xs" muted>{row.newLine === null ? '' : String(row.newLine)}</Text>
        </Box>
        <Text size="xs" tone={newTone} truncate>{row.newText === null ? '' : row.newText}</Text>
      </Box>
    </Box>
  )
}

/** inline 单行：单列上下文着色。 */
function InlineRow(props: { row: FlatRow }) {
  const { row } = props
  const tone = row.kind === 'add' ? 'success' : row.kind === 'del' ? 'danger' : undefined
  const lineNo = row.kind === 'add' ? row.newLine : row.oldLine
  return (
    <Box direction="row" align="center" gap="xs" shrink={false} height={18}>
      <Box width={LINE_NO_PX} shrink={false} align="end">
        <Text size="xs" muted>{lineNo === null ? '' : String(lineNo)}</Text>
      </Box>
      <Text size="xs" tone={tone} truncate>{row.text}</Text>
    </Box>
  )
}

/**
 * diff 视图：模式切换行 + hunk 序列（头 + 行窗口）+ 分片续取/截断提示。
 */
export function DiffViewer(props: DiffViewerProps) {
  const { state } = props
  const t = stringsFor(props.locale)
  if (state.status === 'idle') {
    return (
      <Text muted size="xs">
        {t.ui.selectFileHint}
      </Text>
    )
  }
  if (state.status === 'loading') {
    return <Spinner label={t.ui.loading} />
  }
  if (state.status === 'error') {
    return (
      <Callout tone="danger" title={t.ui.diffLoadFailed}>
        <Text size="xs">{state.error}</Text>
        <Button variant="outline" size="xs" disabled={false} onPress={props.onRetry}>
          {t.ui.retry}
        </Button>
      </Callout>
    )
  }
  const modeRow = (
    <Row gap="xs" align="center">
      <Button
        variant={props.mode === 'side-by-side' ? 'solid' : 'outline'}
        size="xs"
        disabled={false}
        onPress={() => props.onModeChange('side-by-side')}
      >
        {t.ui.diffModeSideBySide}
      </Button>
      <Button
        variant={props.mode === 'inline' ? 'solid' : 'outline'}
        size="xs"
        disabled={false}
        onPress={() => props.onModeChange('inline')}
      >
        {t.ui.diffModeInline}
      </Button>
    </Row>
  )
  if (state.hunks.length === 0) {
    return (
      <Box direction="column" gap="sm">
        {modeRow}
        <EmptyState icon="file-text" title={t.ui.noDiffTitle} description={t.ui.noDiffDesc} />
      </Box>
    )
  }
  // 行窗口：跨 hunk 累计行数，超出窗口的部分经「继续展示后续行」续展
  const rendered: Array<{ hunk: DiffHunk; rows: Array<AlignedRow> | Array<FlatRow> }> = []
  let used = 0
  let total = 0
  for (const hunk of state.hunks) {
    const starts = startsOf(hunk)
    const rows =
      props.mode === 'side-by-side'
        ? alignHunkLines(hunk.lines, starts)
        : flattenHunkLines(hunk.lines, starts)
    total += rows.length
    if (used < props.rowCap) {
      const slice = rows.slice(0, props.rowCap - used)
      used += slice.length
      rendered.push({ hunk, rows: slice })
    }
  }
  return (
    <Box direction="column" gap="xs">
      {modeRow}
      {state.truncated ? (
        <Callout tone="warning" title={t.ui.truncatedTitle}>
          <Text size="xs">{t.ui.truncatedDesc}</Text>
        </Callout>
      ) : null}
      <Box direction="column" gap="none" height={320} scroll="y" shrink={false}>
        {rendered.map((part, index) => (
          <Box key={`hunk-${index}`} direction="column" gap="none" shrink={false}>
            <Text size="xs" muted weight="semibold">{part.hunk.header}</Text>
            {part.rows.map((row, rowIndex) =>
              props.mode === 'side-by-side' ? (
                <SideRow key={`r-${rowIndex}`} row={row as AlignedRow} />
              ) : (
                <InlineRow key={`r-${rowIndex}`} row={row as FlatRow} />
              )
            )}
          </Box>
        ))}
      </Box>
      {total > props.rowCap ? (
        <Row gap="xs" align="center">
          <Text size="xs" muted>{rowsShownLine(props.locale, props.rowCap, total)}</Text>
          <Button variant="outline" size="xs" disabled={false} onPress={props.onRaiseRows}>
            {t.ui.showMoreRows}
          </Button>
        </Row>
      ) : null}
      {state.hasMore ? (
        <Row gap="xs" align="center">
          <Button variant="outline" size="xs" disabled={false} onPress={props.onLoadMoreHunks}>
            {t.ui.loadMoreHunks}
          </Button>
        </Row>
      ) : null}
    </Box>
  )
}
