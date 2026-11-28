// 面板 ↔ worker 类型契约，双侧共用（声明合并进 'orca' 模块，照抄 hello-worker-panel 做法）。
// 请求与响应字段定义见方案 §6.5 接口与数据契约。
export {}

/** 一行仓库信息（repos.scan 返回行，纯文件发现，不含 git 子进程聚合）。 */
export interface RepoInfo {
  /** 仓库唯一键：工作树真实路径。 */
  key: string
  /** 目录名。 */
  name: string
  /** 相对工作树根路径（分隔符 /）。 */
  relPath: string
  /** 当前分支名；detached HEAD 为 null。 */
  branch: string | null
  /** HEAD 提交 sha；空仓为 null。 */
  head: string | null
  /** 是否 submodule（.git 为指向父仓 .git/modules/ 的 gitfile）。 */
  isSubmodule: boolean
}

/** 提交行（graph.load 返回行；lane 由面板端纯函数计算，不占传输体积）。 */
export interface CommitRow {
  sha: string
  /** 父提交 sha 列表（按 git log 顺序）。 */
  parents: string[]
  /** 指向该提交的 refs（分支/tag/HEAD 等装饰）。 */
  refs: string[]
  /** 提交标题（subject）。 */
  message: string
  author: string
  email: string
  /** ISO 严格格式时间。 */
  date: string
  /** 变更文件数。 */
  files: number
  /** 新增行数合计。 */
  add: number
  /** 修改行数合计（numstat 中同时含增删的文件按修改计）。 */
  mod: number
  /** 删除行数合计。 */
  del: number
}

/** hunk 分片（commit.diff 返回行）。 */
export interface DiffHunk {
  /** @@ 头（含旧/新起止行号）。 */
  header: string
  /** hunk 正文行（含 +/-/ 前缀）。 */
  lines: string[]
}

declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginRequests {
    /** 通道联通探活：解析 workspaceId 对应工作树根路径并原样返回。 */
    'ping': { input: { workspaceId: string }; output: { ok: boolean; rootPath: string } }
    /** 仓库扫描：工作树根 + 1~3 级子目录 git 仓库发现。 */
    'repos.scan': { input: { workspaceId: string }; output: { repos: RepoInfo[]; revision: string } }
    /** 分支与 tag 列表（含 ahead/behind）。 */
    'branches.list': {
      input: { repoKey: string }
      output: {
        branches: Array<{ name: string; sha: string; isHead: boolean; ahead: number | null; behind: number | null }>
        tags: Array<{ name: string; sha: string }>
      }
    }
    /** 提交图分页加载。 */
    'graph.load': {
      input: {
        repoKey: string
        /** refs 限定：'all'（默认）/ 'current' / 指定分支名或 rev。 */
        refs?: string
        cursor?: number
        limit?: number
        /** 搜索：message/author 字段映射为 --grep/--author。 */
        search?: { text: string; caseSensitive?: boolean; fields?: Array<'message' | 'author'> }
      }
      output: { commits: CommitRow[]; nextCursor: number | null; revision: string | null }
    }
    /** 提交文件列表（sha 为 'WIP' 时取工作区对 HEAD 的变更）。 */
    'commit.files': {
      input: { repoKey: string; sha: string }
      output: {
        /** status 为 --name-status 原值首字母：A/M/D/T，重命名含相似度（如 R100），复制为 C。 */
        files: Array<{ path: string; status: string; add: number | null; del: number | null }>
        summary: { add: number; mod: number; del: number }
      }
    }
    /** 提交/工作区单文件 diff 的 hunk 分片。 */
    'commit.diff': {
      input: { repoKey: string; sha: string; path: string; cursor?: number }
      output: { hunks: DiffHunk[]; hasMore: boolean; cursor: number | null; truncated: boolean }
    }
    /** 工作区状态（porcelain v2 解析）。 */
    'wip.status': {
      input: { repoKey: string }
      output: {
        files: Array<{ path: string; staged: string | null; unstaged: string | null; untracked: boolean }>
        summary: { add: number; mod: number; del: number }
        branchInfo: { head: string | null; ahead: number | null; behind: number | null } | null
      }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginPanelEvents {
    /** worker 侧 .git 监视去抖后推送：仓库有变更，面板重拉当前页。 */
    'graph.changed': { repoKey: string; revision: string }
  }
}
