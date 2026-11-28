// Lower change-region assembly: collapse header + stat line (N files changed +A ~M -D) + FileTree + DiffViewer.
// The host component panel has no drag events (E-04), so the original draggable splitter becomes a collapse/expand toggle (D-008).
import { Box, Button, Callout, IconButton, Row, Spinner, Text } from 'orca'
import { statLine, stringsFor } from '../i18n.mjs'
import { FileTree } from './FileTree'
import type { FileEntryVM, FileTreeNode } from './FileTree'
import { DiffViewer } from './DiffViewer'
import type { DiffMode, DiffViewState } from './DiffViewer'

/** File-list data-plane state. */
export interface FilesState {
  status: 'idle' | 'loading' | 'error' | 'ready'
  files: FileEntryVM[]
  summary: { add: number; mod: number; del: number } | null
  error: string | null
}

/** LowerRegion props. */
export interface LowerRegionProps {
  /** Host UI language (resolved by the panel; components never read env). */
  locale: string
  /** Lower-region collapsed state (remembered via atom persist, TC-010). */
  collapsed: boolean
  onToggleCollapsed: () => void
  filesState: FilesState
  /** Grouped-tree roots (built from files on the panel side). */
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
 * Lower change region: file tree and inline diff of the selected commit/WIP.
 */
export function LowerRegion(props: LowerRegionProps) {
  const t = stringsFor(props.locale)
  const stats =
    props.filesState.status === 'ready' && props.filesState.summary !== null
      ? statLine(
          props.locale,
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
          label={props.collapsed ? t.ui.lowerExpandLabel : t.ui.lowerCollapseLabel}
          tooltip={props.collapsed ? t.ui.lowerExpandLabel : t.ui.lowerCollapseLabel}
          variant="ghost"
          disabled={false}
          onPress={props.onToggleCollapsed}
        />
        <Text size="sm" weight="semibold">{t.ui.lowerRegionTitle}</Text>
        {stats !== null ? (
          <Text size="xs" muted>
            {stats}
          </Text>
        ) : null}
      </Row>
      {props.collapsed ? null : (
        <Box direction="column" gap="sm">
          {props.filesState.status === 'loading' ? (
            <Spinner label={t.ui.loading} />
          ) : props.filesState.status === 'error' ? (
            <Callout tone="danger" title={t.ui.filesLoadFailed}>
              <Text size="xs">{props.filesState.error}</Text>
              <Button variant="outline" size="xs" disabled={false} onPress={props.onRetryFiles}>
                {t.ui.retry}
              </Button>
            </Callout>
          ) : props.filesState.status === 'ready' && props.filesState.files.length === 0 ? (
            <Text muted size="xs">
              {t.ui.noFilesDesc}
            </Text>
          ) : (
            <Box direction="column" gap="none" height={180} scroll="y" shrink={false}>
              <FileTree
                locale={props.locale}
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
            locale={props.locale}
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
