// Git 分支图面板入口（P2 最小骨架：通道联通 + 仓库扫描展示；上/下区 UI 属 P4/P5）。
// 免构建 TSX：Orca 加载时剥类型、编译 JSX、解析相对导入；只允许 import 'orca' 与相对导入。
import { atom, host, plugin, read, set, Stack, Text, Badge, EmptyState } from 'orca'

/** 通道联通结果：ping 返回的工作树根路径。 */
const rootPath = atom<string | null>(null)
/** 仓库扫描结果（P2 展示仓库清单；P4 由上区工具栏接管）。 */
const repos = atom<Array<{ name: string; relPath: string; branch: string | null }>>([])
/** 面板错误态（worker 报错原文，中文提示）。 */
const errorText = atom<string | null>(null)

/** 拉取通道与仓库列表：readContext 取 workspaceId → ping 验证通道 → repos.scan。 */
async function refresh(): Promise<void> {
  try {
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    if (!context || typeof context.workspaceId !== 'string') {
      set(errorText, '当前 Orca 版本未提供工作区上下文（需 1.4.259+）')
      return
    }
    const ping = await plugin.request('ping', { workspaceId: context.workspaceId })
    set(rootPath, ping.rootPath)
    const scan = await plugin.request('repos.scan', { workspaceId: context.workspaceId })
    set(repos, scan.repos)
    set(errorText, null)
  } catch (error) {
    set(errorText, error instanceof Error ? error.message : String(error))
  }
}

/** 面板挂载前执行一次；subscriptions 随面板销毁自动清理。 */
export function setup(): void {
  // worker 收到 graph.changed 推送后重拉（P3 watcher 接入）
  void plugin.on('graph.changed', () => void refresh())
  void refresh()
}

/** 面板组件：P2 占位布局（标题 + 根路径 + 仓库清单）。 */
export default function Panel() {
  const err = read(errorText)
  if (err) {
    return (
      <Stack gap="md">
        <Text>加载失败</Text>
        <Text tone="danger">{err}</Text>
      </Stack>
    )
  }
  const list = read(repos)
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Text weight="semibold">Git 分支图</Text>
        <Text muted size="xs">
          工作树根：{read(rootPath) ?? '解析中…'}
        </Text>
      </Stack>
      {list.length === 0 ? (
        <EmptyState title="未发现仓库" description="当前工作树内没有 git 仓库。" />
      ) : (
        <Stack gap="xs">
          {list.map((repo) => (
            <Stack key={repo.relPath} gap="none">
              <Text>
                {repo.name} <Badge>{repo.branch ?? '分离头指针'}</Badge>
              </Text>
              <Text muted size="xs">
                {repo.relPath === '' ? '（工作树根）' : repo.relPath}
              </Text>
            </Stack>
          ))}
        </Stack>
      )}
    </Stack>
  )
}
