// TC-004 projection part: host git answers projected into the panel protocol shapes.
// Target: worker/host-project.mjs (pure functions; no git, no fs)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  filterCommits,
  projectCommitFiles,
  projectHistory,
  projectRefs,
  projectRepos,
  projectStatus
} from '../worker/host-project.mjs'

const SHA1 = 'a'.repeat(40)
const SHA2 = 'b'.repeat(40)
const SHA3 = 'c'.repeat(40)

/** Host git.workspaceRepos answer with the root repo on main at SHA2. */
function reposAnswer() {
  return {
    repos: [
      { relPath: '', name: 'root', branch: 'main', head: SHA2 },
      { relPath: 'sub', name: 'sub', branch: null, head: null }
    ],
    revision: 'r1'
  }
}

/** Host git.refs answer: main at SHA2, origin/main at SHA2, tag v1 at SHA1. */
function refsAnswer() {
  return {
    refs: [
      { id: 'refs/heads/main', name: 'main', revision: SHA2, category: 'branches', worktree: true },
      { id: 'refs/remotes/origin/main', name: 'origin/main', revision: SHA2, category: 'remote branches', worktree: false },
      { id: 'refs/tags/v1', name: 'v1', revision: SHA1, category: 'tags', worktree: false }
    ]
  }
}

/** Host git.history answer: two commits, SHA2 on top (SHA1 carries no statistics: merge/empty shape). */
function historyAnswer(hasMore = false) {
  return {
    commits: [
      {
        sha: SHA2,
        parents: [SHA1],
        author: 'alice',
        timestamp: Date.UTC(2026, 10, 1, 2, 0, 0),
        subject: 'second',
        refs: ['main', 'origin/main'],
        statistics: { files: 3, insertions: 12, deletions: 4 }
      },
      { sha: SHA1, parents: [], author: 'bob', timestamp: Date.UTC(2026, 9, 1, 2, 0, 0), subject: 'first', refs: ['v1'] }
    ],
    hasMore
  }
}

test('TC-004-1 正常：repos 投影保留 relPath 作为 repoKey，不暴露绝对路径', () => {
  const { repos, revision } = projectRepos(reposAnswer())
  assert.equal(revision, 'r1')
  assert.deepEqual(repos.map((repo) => repo.key), ['', 'sub'])
  assert.deepEqual(repos[0], { key: '', name: 'root', relPath: '', branch: 'main', head: SHA2 })
  assert.equal(JSON.stringify(repos).includes('/'), false, '投影结果不得携带绝对路径')
})

test('TC-004-1 正常：history 投影取 refs 列表重建 HEAD 箭头与 tag 前缀装饰', () => {
  const page = projectHistory(historyAnswer(), {
    refs: refsAnswer(),
    repos: reposAnswer(),
    repo: '',
    cursor: 0
  })
  assert.equal(page.commits.length, 2)
  // HEAD commit: arrow first, bare current branch kept as the extra ref, remote kept; tag commit keeps 'tag: v1'
  assert.deepEqual(page.commits[0].refs, ['HEAD -> main', 'main', 'origin/main'])
  assert.deepEqual(page.commits[1].refs, ['tag: v1'])
  // CommitRow fields: subject → message, epoch ms → local ISO datetime string
  assert.equal(page.commits[0].message, 'second')
  assert.equal(page.commits[0].author, 'alice')
  assert.match(page.commits[0].date, /^2026-11-01T\d{2}:00:00[+-]\d{2}:\d{2}$/)
  // The host page carries no per-commit statistics: the counts stay null (no made-up zero)
  assert.deepEqual(page.commits[0].statistics, { files: 3, insertions: 12, deletions: 4 })
  assert.equal(page.commits[1].statistics, null, '无统计的提交按缺值投射为 null')
  assert.equal('files' in page.commits[0], false, '旧的 files 字段已移除')
  assert.equal('add' in page.commits[0], false)
  assert.equal('mod' in page.commits[0], false)
  assert.equal('del' in page.commits[0], false)
  assert.equal(page.nextCursor, null)
  assert.equal(page.revision, SHA2)
})

test('TC-004-2 边界：hasMore 时 nextCursor 按已消费的原始行数推进（搜索过滤不吞行）', () => {
  const page = projectHistory(historyAnswer(true), {
    refs: refsAnswer(),
    repos: reposAnswer(),
    repo: '',
    cursor: 100,
    search: { text: 'first', caseSensitive: false, fields: ['message'], regex: false }
  })
  assert.equal(page.commits.length, 1, '本地过滤只留下匹配行')
  assert.equal(page.commits[0].sha, SHA1)
  assert.equal(page.nextCursor, 102, 'cursor 推进原始页长，不因过滤回退')
})

test('TC-004-1 正常：search 字段 AND 组合、大小写开关与正则开关', () => {
  const commits = historyAnswer().commits
  assert.equal(filterCommits(commits, { text: 'SECOND' }).length, 1, '默认大小写不敏感的子串匹配')
  assert.equal(filterCommits(commits, { text: 'SECOND', caseSensitive: true }).length, 0, '大小写开关生效')
  assert.equal(filterCommits(commits, { text: 'ali', fields: ['author'] }).length, 1, 'author 字段匹配')
  // Two fields AND one keyword: it must hit both fields (the pre-P4 --grep/--author semantics)
  assert.equal(filterCommits(commits, { text: 'seco', fields: ['message', 'author'] }).length, 0, '只命中 message 不算')
  assert.equal(filterCommits(commits, { text: 'alice', fields: ['message', 'author'] }).length, 0, '只命中 author 不算')
  assert.equal(filterCommits(commits, { text: 'sec.nd', regex: true }).length, 1, '正则开关按正则解释')
  assert.equal(filterCommits(commits, { text: 'sec.nd', regex: false }).length, 0, '关闭正则时按普通子串')
  assert.deepEqual(filterCommits(commits, undefined), commits, '无搜索参数原样返回')
})

test('TC-005-1 正常：refs 投影为 BranchInfo/TagInfo，分支项含 pushed 与 worktree', () => {
  const { branches, tags } = projectRefs(refsAnswer(), 'main')
  assert.deepEqual(branches, [{ name: 'main', sha: SHA2, isHead: true, pushed: true, worktree: true }])
  assert.deepEqual(tags, [{ name: 'v1', sha: SHA1 }])
})

test('TC-005-3 异常：宿主 refs 不带 worktree 标志时按 false 处理且不抛错', () => {
  const { branches } = projectRefs(
    { refs: [{ category: 'branches', name: 'feat/x', revision: SHA3 }] },
    'feat/x'
  )
  assert.deepEqual(branches, [{ name: 'feat/x', sha: SHA3, isHead: true, pushed: false, worktree: false }])
})

// ---- DP-20261201-05 (REQ-001 / REQ-003 / REQ-007): the branch facts behind the refs status icons ----

test('TC-001-1 正常：同名远端跟踪引用尖端一致即已推送，工作树路径原样投影', () => {
  const answer = {
    refs: [
      { category: 'branches', name: 'main', revision: SHA2, worktree: true },
      { category: 'branches', name: 'feat', revision: SHA1, worktree: false },
      { category: 'remote branches', name: 'origin/main', revision: SHA2, worktree: false },
      { category: 'remote branches', name: 'origin/feat', revision: SHA1, worktree: false }
    ]
  }
  const { branches } = projectRefs(answer, 'main')
  assert.deepEqual(branches, [
    { name: 'main', sha: SHA2, isHead: true, pushed: true, worktree: true },
    { name: 'feat', sha: SHA1, isHead: false, pushed: true, worktree: false }
  ])
})

test('TC-001-2 边界：斜杠分支只匹配自身远端名，标签与远端引用不产生分支项', () => {
  const withOwnRemote = {
    refs: [
      { category: 'branches', name: 'feat/x', revision: SHA3, worktree: false },
      { category: 'remote branches', name: 'origin/feat/x', revision: SHA3, worktree: false },
      { category: 'remote branches', name: 'origin/feat', revision: SHA3, worktree: false },
      { category: 'tags', name: 'v1', revision: SHA1, worktree: false }
    ]
  }
  const { branches, tags } = projectRefs(withOwnRemote, 'feat/x')
  assert.deepEqual(branches, [{ name: 'feat/x', sha: SHA3, isHead: true, pushed: true, worktree: false }])
  assert.deepEqual(tags, [{ name: 'v1', sha: SHA1 }])
  // Only the parent-named remote ref exists: feat/x itself carries no own remote-tracking ref
  const onlyParentRemote = {
    refs: [
      { category: 'branches', name: 'feat/x', revision: SHA3, worktree: false },
      { category: 'remote branches', name: 'origin/feat', revision: SHA3, worktree: false }
    ]
  }
  assert.equal(projectRefs(onlyParentRemote, 'feat/x').branches[0].pushed, false, 'origin/feat 不是 feat/x 的远端同名引用')
})

test('TC-001-3 异常：无远端引用全部未推送；远端名含斜杠不匹配', () => {
  const noRemote = projectRefs({ refs: [{ category: 'branches', name: 'main', revision: SHA2 }] }, 'main')
  assert.deepEqual(noRemote.branches, [{ name: 'main', sha: SHA2, isHead: true, pushed: false, worktree: false }])
  const nestedRemote = projectRefs(
    {
      refs: [
        { category: 'branches', name: 'main', revision: SHA2 },
        { category: 'remote branches', name: 'team/origin/main', revision: SHA2 }
      ]
    },
    'main'
  )
  assert.equal(nestedRemote.branches[0].pushed, false, '远端名含 / 时不匹配')
})

test('TC-004-1 正常：status 投影合并同一路径的 staged/unstaged 行并聚合文件计数', () => {
  const answer = {
    entries: [
      { path: 'a.txt', status: 'modified', area: 'staged', oldPath: null, added: null, removed: null },
      { path: 'a.txt', status: 'modified', area: 'unstaged', oldPath: null, added: null, removed: null },
      { path: 'new.txt', status: 'untracked', area: 'untracked', oldPath: null, added: null, removed: null },
      { path: 'gone.txt', status: 'deleted', area: 'unstaged', oldPath: null, added: null, removed: null }
    ],
    head: SHA2,
    branch: 'main',
    upstream: { hasUpstream: true, upstreamName: 'origin/main', ahead: 2, behind: 1 }
  }
  const status = projectStatus(answer)
  assert.deepEqual(status.files, [
    { path: 'a.txt', staged: 'M', unstaged: 'M', untracked: false, conflicted: false },
    { path: 'new.txt', staged: null, unstaged: null, untracked: true, conflicted: false },
    { path: 'gone.txt', staged: null, unstaged: 'D', untracked: false, conflicted: false }
  ])
  assert.deepEqual(status.summary, { add: 1, mod: 1, del: 1 })
  assert.equal('branchInfo' in status, false, 'wip.status 不再投影 branchInfo')
})

test('TC-005-2 边界：wip.status 返回键只有 files/summary/lineStats', () => {
  const status = projectStatus({ entries: [], head: SHA2, branch: 'main', upstream: null })
  assert.deepEqual(Object.keys(status).sort(), ['files', 'lineStats', 'summary'])
  assert.equal('branchInfo' in status, false)
})

test('TC-005-1 正常：status 投影对全部 entry 的 added/removed 求和为 lineStats', () => {
  const status = projectStatus({
    entries: [
      { path: 'a.txt', status: 'modified', area: 'staged', oldPath: null, added: 3, removed: 1 },
      { path: 'a.txt', status: 'modified', area: 'unstaged', oldPath: null, added: 2, removed: 4 },
      { path: 'new.txt', status: 'untracked', area: 'untracked', oldPath: null, added: null, removed: null }
    ],
    head: SHA2,
    branch: 'main',
    upstream: null
  })
  assert.deepEqual(status.files.find(file => file.path === 'a.txt').stats, {
    staged: { add: 3, del: 1 },
    unstaged: { add: 2, del: 4 }
  })
  assert.deepEqual(status.lineStats, { insertions: 5, deletions: 5 }, 'staged 与 unstaged 两条 entry 都求和')
})

test('TC-005-2 边界：全部 entry 的 added/removed 为 null 时 lineStats 为 null（不伪造零）', () => {
  const status = projectStatus({
    entries: [
      { path: 'a.txt', status: 'modified', area: 'staged', oldPath: null, added: null, removed: null },
      { path: 'a.txt', status: 'modified', area: 'unstaged', oldPath: null, added: null, removed: null }
    ],
    head: SHA2,
    branch: 'main',
    upstream: null
  })
  assert.equal(status.lineStats, null)
})

test('TC-005-3 异常：空 entry 列表返回 lineStats=null 与空文件数组', () => {
  const status = projectStatus({ entries: [], head: null, branch: null, upstream: null })
  assert.deepEqual(status.files, [])
  assert.equal(status.lineStats, null)
})

// ---- DP-20261208-01 (REQ-009): the status projection carries the host's conflict flag ----

test('TC-006-1 正常：冲突条目投影 conflicted=true，普通条目为 false', () => {
  const status = projectStatus({
    entries: [
      { path: 'a.txt', status: 'modified', area: 'staged', oldPath: null, added: null, removed: null, conflicted: true },
      { path: 'a.txt', status: 'modified', area: 'unstaged', oldPath: null, added: null, removed: null, conflicted: true },
      { path: 'b.txt', status: 'modified', area: 'unstaged', oldPath: null, added: null, removed: null }
    ],
    head: SHA2,
    branch: 'main',
    upstream: null
  })
  assert.equal(status.files.find((row) => row.path === 'a.txt').conflicted, true)
  assert.equal(status.files.find((row) => row.path === 'b.txt').conflicted, false)
})

test('TC-006-3 异常：冲突条目缺 area 时不抛错，冲突标记照常投影', () => {
  const status = projectStatus({
    entries: [{ path: 'a.txt', status: 'modified', conflicted: true }],
    head: SHA2,
    branch: 'main',
    upstream: null
  })
  assert.deepEqual(status.files, [
    { path: 'a.txt', staged: null, unstaged: null, untracked: false, conflicted: true }
  ])
})

test('TC-004-1 正常：commitFiles 投影状态词为字母并保留行统计', () => {
  const answer = {
    entries: [
      { path: 'b.txt', status: 'added', oldPath: null, added: 3, removed: 0 },
      { path: 'a.txt', status: 'modified', oldPath: null, added: 1, removed: 2 },
      { path: 'c.png', status: 'modified', oldPath: null, added: null, removed: null }
    ]
  }
  const { files, summary } = projectCommitFiles(answer)
  assert.deepEqual(files.map((file) => [file.path, file.status]), [
    ['a.txt', 'M'],
    ['b.txt', 'A'],
    ['c.png', 'M']
  ])
  assert.deepEqual(files[2], { path: 'c.png', status: 'M', add: null, del: null }, '二进制行统计为 null')
  assert.deepEqual(summary, { add: 1, mod: 2, del: 0 })
})

test('TC-004-2 边界：空仓历史（零提交）投影为空页，revision 退回 HEAD', () => {
  const page = projectHistory(
    { commits: [], hasMore: false },
    {
      refs: { refs: [] },
      repos: { repos: [{ relPath: '', name: 'empty', branch: 'main', head: null }], revision: '' },
      repo: '',
      cursor: 0
    }
  )
  assert.deepEqual(page.commits, [])
  assert.equal(page.nextCursor, null)
  assert.equal(page.revision, null)
})

test('TC-010 upstream projection requires exact remote tracking identity and revision', () => {
  const remote = { name: 'work/release', category: 'remote branches', revision: SHA2 }
  const refs = { refs: [
    { category: 'branches', name: 'work/release', revision: SHA1 },
    { category: 'remote branches', name: 'other/work/release', revision: SHA1 }, remote
  ] }
  const upstream = { hasUpstream: true, upstreamName: remote.name }
  assert.equal(projectRefs(refs, 'main', upstream).upstreamSha, SHA2)
  assert.equal(projectRefs(refs, '', upstream).upstreamSha, null)
  assert.equal(projectRefs(refs, 'main', null).upstreamSha, null)
  assert.equal(projectRefs(refs, 'main', { ...upstream, hasUpstream: false }).upstreamSha, null)
  assert.equal(projectRefs(refs, 'main', { ...upstream, upstreamName: 'release' }).upstreamSha, null)
  assert.equal(projectRefs(refs, 'main', { ...upstream, upstreamName: null }).upstreamSha, null)
  remote.revision = null
  assert.equal(projectRefs(refs, 'main', upstream).upstreamSha, null)
})
