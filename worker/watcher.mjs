// .git 监视去抖与 worker 推送（方案 §6.3.3 自动刷新，TC-014，D-003）。
// 监视 gitDir 下 HEAD（文件）、refs（递归目录）、index（文件）；400ms 去抖后回调推送。
// watch 失败显式降级标记（degraded），面板侧退化为手动刷新；仓库删除自动清理监听。
import { watch } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** 默认去抖窗口（毫秒）。 */
export const DEFAULT_DEBOUNCE_MS = 400

/**
 * 读取 gitDir/HEAD 内容作为 revision 令牌（原始内容 trim：ref 行或分离 sha）。
 * @param {string} gitDir gitdir 路径
 */
async function headRevision(gitDir) {
  try {
    return (await readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
  } catch {
    return ''
  }
}

/**
 * 创建仓库监视器。
 * @param {{ onChanged: (repoKey: string, revision: string) => void, debounceMs?: number }} opts
 *   onChanged：去抖后的变更回调（worker 侧接 orca.panels.post('graph.changed', …)）
 * @returns {{
 *   watch(repoKey: string, gitDir: string): void,
 *   unwatch(repoKey: string): void,
 *   dispose(): void,
 *   status(): Record<string, { degraded: boolean, reason?: string }>
 * }}
 */
export function createRepoWatcher({ onChanged, debounceMs = DEFAULT_DEBOUNCE_MS }) {
  /** 每 repoKey 的监听状态：watchers 句柄、去抖定时器、降级信息。 */
  const entries = new Map()

  /** 清理单个 repo 的全部监听与定时器。 */
  function cleanup(repoKey) {
    const entry = entries.get(repoKey)
    if (!entry) {
      return
    }
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
    }
    for (const watcher of entry.watchers) {
      watcher.close()
    }
    entries.delete(repoKey)
  }

  /** 触发去抖：窗口内多次事件合并为一次回调；HEAD 已消失则直接清理。 */
  function schedule(repoKey, gitDir) {
    const entry = entries.get(repoKey)
    if (!entry) {
      return
    }
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
    }
    entry.timer = setTimeout(() => {
      entry.timer = null
      // HEAD 不可读：仓库已删除，清理监听（不再推送）
      void stat(join(gitDir, 'HEAD')).then(
        () => {
          void headRevision(gitDir).then((revision) => onChanged(repoKey, revision))
        },
        () => cleanup(repoKey)
      )
    }, debounceMs)
  }

  /**
   * 对单个目标建立 fs.watch。
   * 失败（目标不存在/平台不支持 recursive）→ 该 repo 显式降级并清理。
   */
  function watchTarget(repoKey, gitDir, target, recursive) {
    const entry = entries.get(repoKey)
    let watcher
    try {
      watcher = watch(target, { recursive }, () => schedule(repoKey, gitDir))
    } catch (error) {
      degrade(repoKey, `fs.watch ${target} 失败：${error.message}`)
      return
    }
    watcher.on('error', (error) => {
      // 监听中断：目录被删除视为清理，其余降级
      if (error.code === 'ENOENT') {
        cleanup(repoKey)
        return
      }
      degrade(repoKey, `fs.watch ${target} 错误：${error.message}`)
    })
    entry.watchers.push(watcher)
  }

  /** 显式降级：关闭全部监听，登记降级原因（面板侧退化为手动刷新）。 */
  function degrade(repoKey, reason) {
    const entry = entries.get(repoKey)
    if (!entry) {
      return
    }
    for (const watcher of entry.watchers) {
      watcher.close()
    }
    entry.watchers = []
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    entry.degraded = true
    entry.reason = reason
  }

  return {
    /** 开始监视一个仓库（gitDir 为真实 gitdir：主仓 .git 目录或 gitfile 解析目标）。 */
    watch(repoKey, gitDir) {
      // 重复 watch：先清理旧监听，只保留一套
      cleanup(repoKey)
      entries.set(repoKey, { watchers: [], timer: null, degraded: false })
      watchTarget(repoKey, gitDir, join(gitDir, 'HEAD'), false)
      watchTarget(repoKey, gitDir, join(gitDir, 'refs'), true)
      watchTarget(repoKey, gitDir, join(gitDir, 'index'), false)
      // 建立失败（如递归不支持）时 entries 中保留降级标记
      const entry = entries.get(repoKey)
      if (entry.degraded === true && entry.watchers.length === 0) {
        entry.reason = entry.reason ?? '未知原因'
      }
    },
    /** 停止监视一个仓库。 */
    unwatch(repoKey) {
      cleanup(repoKey)
    },
    /** 停止全部监视。 */
    dispose() {
      for (const repoKey of [...entries.keys()]) {
        cleanup(repoKey)
      }
    },
    /** 各仓库监听状态（降级显式可见）。 */
    status() {
      const out = {}
      for (const [repoKey, entry] of entries) {
        out[repoKey] = entry.degraded ? { degraded: true, reason: entry.reason } : { degraded: false }
      }
      return out
    }
  }
}
