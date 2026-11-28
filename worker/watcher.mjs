// .git 监视去抖与 worker 推送（方案 §6.3.3 自动刷新，TC-014，D-003）。
// 监视 gitDir 下 HEAD（文件）、refs（递归目录）、index（文件）；400ms 去抖后回调推送。
// 推送前做内容指纹比对（HEAD+指向 ref+index 字节数+refs 树签名）：内容未变的伪事件
// （如宿主 git status 刷新 index stat 缓存、fs.watch 初始事件）不推送，避免面板无谓重载。
// watch 失败显式降级标记（degraded），面板侧退化为手动刷新；仓库删除自动清理监听。
import { watch } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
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
 * 递归收集目录签名：`相对路径:mtime;…`（refs 的增删改都会改变签名）。
 * @param {string} dir 目录路径
 * @param {string} [prefix] 相对前缀
 */
async function dirSignature(dir, prefix = '') {
  let out = ''
  let dirents
  try {
    dirents = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const dirent of dirents) {
    const full = join(dir, dirent.name)
    const rel = prefix === '' ? dirent.name : `${prefix}/${dirent.name}`
    if (dirent.isDirectory()) {
      out += await dirSignature(full, rel)
    } else {
      let mtime = ''
      try {
        mtime = String((await stat(full)).mtimeMs)
      } catch {
        mtime = 'gone'
      }
      out += `${rel}:${mtime};`
    }
  }
  return out
}

/**
 * 仓库内容指纹：HEAD 内容（工作树 gitdir）+ 指向 ref 的内容（commonDir 下松散 ref 优先，
 * 缺失读 packed-refs）+ index 字节数 + commonDir/refs 树签名。
 * index 用字节数而非 mtime：git status 仅刷新 stat 缓存（字节不变）不应触发推送，
 * git add 重写索引（字节变化）应触发。链接工作树的分支 ref 位于主仓 common dir（D-011）。
 * @param {string} gitDir 工作树 gitdir 路径
 * @param {string} commonDir 共享 gitdir 路径（普通仓库与 gitDir 相同）
 */
async function repoFingerprint(gitDir, commonDir) {
  const head = await headRevision(gitDir)
  let pointed = ''
  const refMatch = /^ref: (.+)$/.exec(head)
  if (refMatch) {
    try {
      pointed = (await readFile(join(commonDir, ...refMatch[1].split('/')), 'utf8')).trim()
    } catch {
      try {
        pointed = (await readFile(join(commonDir, 'packed-refs'), 'utf8')).trim()
      } catch {
        pointed = ''
      }
    }
  }
  let indexSize = ''
  try {
    indexSize = String((await stat(join(gitDir, 'index'))).size)
  } catch {
    indexSize = 'none'
  }
  const refsSig = await dirSignature(join(commonDir, 'refs'))
  return `${head}|${pointed}|${indexSize}|${refsSig}`
}

/**
 * 创建仓库监视器。
 * @param {{ onChanged: (repoKey: string, revision: string) => void, debounceMs?: number }} opts
 *   onChanged：去抖后的变更回调（worker 侧接 orca.panels.post('graph.changed', …)）
 * @returns {{
 *   watch(repoKey: string, gitDir: string, commonDir?: string): void,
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
  function schedule(repoKey) {
    const entry = entries.get(repoKey)
    if (!entry) {
      return
    }
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
    }
    entry.timer = setTimeout(() => {
      entry.timer = null
      const { gitDir, commonDir } = entry
      // HEAD 不可读：仓库已删除，清理监听（不再推送）
      void stat(join(gitDir, 'HEAD')).then(
        () => {
          void Promise.all([headRevision(gitDir), repoFingerprint(gitDir, commonDir)]).then(([revision, fingerprint]) => {
            // 基线未就绪（watch 后毫秒级窗口内的事件）：仅建立基线不推送（窗口内真实变更由下一次事件差分）
            if (entry.fingerprint === null) {
              entry.fingerprint = fingerprint
              return
            }
            // 内容未变的伪事件（stat 缓存刷新/初始事件）：不推送
            if (fingerprint === entry.fingerprint) {
              return
            }
            entry.fingerprint = fingerprint
            onChanged(repoKey, revision)
          })
        },
        () => cleanup(repoKey)
      )
    }, debounceMs)
  }

  /**
   * 对单个目标建立 fs.watch。
   * 失败（目标不存在/平台不支持 recursive）→ 该 repo 显式降级并清理。
   */
  function watchTarget(repoKey, target, recursive) {
    const entry = entries.get(repoKey)
    let watcher
    try {
      watcher = watch(target, { recursive }, () => schedule(repoKey))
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
    /**
     * 开始监视一个仓库。
     * @param {string} repoKey 仓库键
     * @param {string} gitDir 工作树 gitdir（主仓 .git 目录或 gitfile 解析目标）
     * @param {string} [commonDir] 共享 gitdir（链接工作树的分支 ref 在主仓，D-011；缺省同 gitDir）
     */
    watch(repoKey, gitDir, commonDir = gitDir) {
      // 重复 watch：先清理旧监听，只保留一套
      cleanup(repoKey)
      entries.set(repoKey, { watchers: [], timer: null, degraded: false, fingerprint: null, gitDir, commonDir })
      // 异步建立内容指纹基线（就绪前的事件仅建基线不推送）
      void repoFingerprint(gitDir, commonDir).then((fingerprint) => {
        const entry = entries.get(repoKey)
        if (entry && entry.fingerprint === null) {
          entry.fingerprint = fingerprint
        }
      })
      // HEAD/index 属工作树 gitdir；refs 属共享 gitdir（普通仓库两者相同）
      watchTarget(repoKey, join(gitDir, 'HEAD'), false)
      watchTarget(repoKey, join(commonDir, 'refs'), true)
      watchTarget(repoKey, join(gitDir, 'index'), false)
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
