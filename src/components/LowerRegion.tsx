// Lower change-region assembly: collapse header + selected-commit row + view tabs + stat line
// (N files changed +A ~M -D) + FileTree + DiffViewer.
// The host component panel has no drag events (E-04), so the original draggable splitter becomes a
// collapse/expand toggle (D-008). Revamp: the selected-commit row shows the short sha as monospace
// Code (REQ-012, Q-001 downgrade — execCommand copy returned false in the host frame, so no copy
// icon renders and the upper-region short-SHA press keeps revealing the full SHA); Tabs switch the
// file area between the grouped tree and a flat full-path list (REQ-013).
import { Box, Button, Callout, Code, IconButton, Row, Spinner, Tab, Tabs, Text } from 'orca'
import { statLine, stringsFor } from '../i18n.mjs'
import { FileTree } from './FileTree'
import type { FileEntryVM, FileTreeNode } from './FileTree'
import { DiffViewer } from './DiffViewer'
import type { DiffMode, DiffViewState } from './DiffViewer'

/** File-area view mode (REQ-013). */
export type FileView = 'tree' | 'list'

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
  /** Fill the main area when the upper region is collapsed (the sibling's share frees up). */
  grow?: boolean
  /** Selected commit sha ('WIP' for the working-tree row, REQ-012). */
  selectedSha: string | null
  /** File-area view mode (remembered via atom persist, REQ-013). */
  fileView: FileView
  onViewChange: (view: FileView) => void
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
 * Lower change region: selected-commit row, file tree/list tabs and inline diff of the selected commit/WIP.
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
  // Selected-commit row content: the WIP row shows its message text, commits their short sha
  const selectedCode = props.selectedSha === null ? null : props.selectedSha === 'WIP' ? t.ui.wipRowMessage : props.selectedSha.slice(0, 7)
  return (
    // minHeight={0} (A-001/D-004): same content-minimum override as UpperRegion — the 25% share
    // stays an upper bound under tall file trees/diffs and the inner scroll box scrolls instead.
    <Box
      direction="column"
      gap="sm"
      border={true}
      padding="sm"
      grow={props.grow}
      height={props.collapsed ? undefined : '25%'}
      minHeight={0}
    >
      <Row gap="xs" align="center">
        <IconButton
          icon={props.collapsed ? 'expand' : 'collapse'}
          label={props.collapsed ? t.ui.lowerExpandLabel : t.ui.lowerCollapseLabel}
          tooltip={props.collapsed ? t.ui.lowerExpandLabel : t.ui.lowerCollapseLabel}
          variant="ghost"
          disabled={false}
          onPress={props.onToggleCollapsed}
        />
        <Text size="xs" weight="semibold">{t.ui.lowerRegionTitle}</Text>
        {stats !== null ? (
          <Text size="xs" muted>
            {stats}
          </Text>
        ) : null}
      </Row>
      {props.collapsed ? null : (
        <Box direction="column" gap="sm" grow scroll="y">
          {selectedCode !== null ? (
            <Row gap="xs" align="center">
              <Text size="xs" muted>{t.ui.selectedCommitLabel}</Text>
              <Code>{selectedCode}</Code>
            </Row>
          ) : null}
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
            <Tabs
              label={t.ui.fileViewLabel}
              value={props.fileView}
              onChange={(value) => props.onViewChange(value === 'list' ? 'list' : 'tree')}
            >
              <Tab value="tree" label={t.ui.fileViewTree} icon="folder">
                <FileTree
                  locale={props.locale}
                  nodes={props.treeNodes}
                  viewMode="tree"
                  collapsed={props.collapsedDirs}
                  onToggleDir={props.onToggleDir}
                  selectedFile={props.selectedFile}
                  onSelectFile={props.onSelectFile}
                  rowCap={props.fileRowCap}
                  onRaiseCap={props.onRaiseFiles}
                />
              </Tab>
              <Tab value="list" label={t.ui.fileViewList} icon="file-text">
                <FileTree
                  locale={props.locale}
                  nodes={props.treeNodes}
                  viewMode="list"
                  collapsed={props.collapsedDirs}
                  onToggleDir={props.onToggleDir}
                  selectedFile={props.selectedFile}
                  onSelectFile={props.onSelectFile}
                  rowCap={props.fileRowCap}
                  onRaiseCap={props.onRaiseFiles}
                />
              </Tab>
            </Tabs>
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
