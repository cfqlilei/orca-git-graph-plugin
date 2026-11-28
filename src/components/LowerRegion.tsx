// 下区变更区装配：折叠头 + 统计行（N 个文件变更 +A ~M -D）+ FileTree + DiffViewer。
// 宿主组件面板无拖拽事件（E-04），原「可拖分隔条」调整为折叠/展开切换（D-008）。
import { Box, Button, Callout, IconButton, Row, Spinner, Text } from 'orca'
import { statLine, UI_TEXT } from '../i18n-zh.mjs'
import { FileTree } from './FileTree'
import type { FileEntryVM, FileTreeNode } from './FileTree'
import { DiffViewer } from './DiffViewer'
import type { DiffMode, DiffViewState } from './DiffViewer'

/** 文件列表数据面状态。 */
export interface FilesState {
  status: 'idle' | 'loading' | 'error' | 'ready'
  files: FileEntryVM[]
  summary: { add: number; mod: number; del: number } | null
  error: string | null
}

/** LowerRegion 入参。 */
export interface LowerRegionProps {
  /** 下区折叠态（atom persist 记忆，TC-010）。 */
  collapsed: boolean
  onToggleCollapsed: () => void
  filesState: FilesState
  /** 分组树根（面板侧由 files 构建）。 */
  treeNodes: FileTreeNode[]
  collapsedDirs: Set<string>
  onToggleDir: (path: string) => void
  selectedFile: string | null
  onSelectFile: (path: string) => void
  fileRowCap: number
  onRaiseFiles: () => void
  onRetryFiles: () => void
  diffState: DiffViewState
  diffMode: DiffMode
  onModeChange: (mode: DiffMode) => void
  diffRowCap: number
  onRaiseDiffRows: () => void
  onLoadMoreHunks: () => void
  onRetryDiff: () => void
}

/**
 * 下区变更区：选中提交/WIP 的文件树与内嵌 diff。
 */
export function LowerRegion(props: LowerRegionProps) {
  const stats =
    props.filesState.status === 'ready' && props.filesState.summary !== null
      ? statLine(
          props.filesState.files.length,
          props.filesState.summary.add,
          props.filesState.summary.mod,
          props.filesState.summary.del
        )
      : null
  return (
    <Box direction="column" gap="sm" border={true} padding="sm">
      <Row gap="xs" align="center">
        <IconButton
          icon={props.collapsed ? 'expand' : 'collapse'}
          label={props.collapsed ? UI_TEXT.lowerExpandLabel : UI_TEXT.lowerCollapseLabel}
          tooltip={props.collapsed ? UI_TEXT.lowerExpandLabel : UI_TEXT.lowerCollapseLabel}
          variant="ghost"
          disabled={false}
          onPress={props.onToggleCollapsed}
        />
        <Text size="sm" weight="semibold">{UI_TEXT.lowerRegionTitle}</Text>
        {stats !== null ? (
          <Text size="xs" muted>
            {stats}
          </Text>
        ) : null}
      </Row>
      {props.collapsed ? null : (
        <Box direction="column" gap="sm">
          {props.filesState.status === 'loading' ? (
            <Spinner label={UI_TEXT.loading} />
          ) : props.filesState.status === 'error' ? (
            <Callout tone="danger" title={UI_TEXT.filesLoadFailed}>
              <Text size="xs">{props.filesState.error}</Text>
              <Button variant="outline" size="xs" disabled={false} onPress={props.onRetryFiles}>
                {UI_TEXT.retry}
              </Button>
            </Callout>
          ) : props.filesState.status === 'ready' && props.filesState.files.length === 0 ? (
            <Text muted size="xs">
              {UI_TEXT.noFilesDesc}
            </Text>
          ) : (
            <Box direction="column" gap="none" height={180} scroll="y" shrink={false}>
              <FileTree
                nodes={props.treeNodes}
                collapsed={props.collapsedDirs}
                onToggleDir={props.onToggleDir}
                selectedFile={props.selectedFile}
                onSelectFile={props.onSelectFile}
                rowCap={props.fileRowCap}
                onRaiseCap={props.onRaiseFiles}
              />
            </Box>
          )}
          <DiffViewer
            state={props.diffState}
            mode={props.diffMode}
            onModeChange={props.onModeChange}
            rowCap={props.diffRowCap}
            onRaiseRows={props.onRaiseDiffRows}
            onLoadMoreHunks={props.onLoadMoreHunks}
            onRetry={props.onRetryDiff}
          />
        </Box>
      )}
    </Box>
  )
}
