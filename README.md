# Git Graph for Orca

> **Requires the [custom Orca fork](https://github.com/cfqlilei/orca).**
> Official Orca 1.4.324 is below the installation minimum.
> Tested with [Orca 1.4.422-cfq.4 (source)](https://github.com/cfqlilei/orca/tree/b62ff546d57b57c4ae0f33452ce8793650410e2e).
> [Download Orca 1.4.422-cfq.5](https://github.com/cfqlilei/orca/releases/tag/v1.4.422-cfq.5) for macOS or Linux.
> [Git Graph releases](https://github.com/cfqlilei/orca-git-graph-plugin/releases) are separate.

A GitLens-style commit graph panel for [Orca](https://github.com/stablyai/orca). It shows the
branch topology of every git repository in your workspace, with a change region whose files open
as diffs in Orca's editor, staging actions on the working tree, a commit box for the staged
changes, plus fetch, pull and branch actions on the workspace root repository.

The panel UI follows Orca's UI language: English by default, with a complete Chinese pack
(`orca.env.locale`, BCP-47). Switching the Orca language applies the next time the panel opens.

## Features

- **Multi-project Bots** — On custom Orca 1.4.428-cfq.2, choose a project in the two-row
  toolbar and search its worktrees and nested repositories together. Switching projects
  restores the last worktree selected in each one.

- **Multi-repo discovery** — Orca's git host API lists the git repositories inside the workspace
  (root included), so local, SSH and paired-server workspaces share one path; the root repository
  is selected by default.
- **Commit row actions** — right-click a commit row of the workspace root repository to fetch,
  pull, create a branch or switch branch, and to copy the branch name, tag name, full SHA, Git URL
  or workspace path; a toolbar **Fetch** button sits next to the branch picker. Write actions stay
  on the root repository; rows of other repositories keep the copy items only.
- **Branch topology graph** — lane-based graph column with commit nodes and a WIP virtual row on
  top of HEAD; cross-lane edges leave the source node and turn into the target lane with a
  quarter arc, one row per commit; branch/tag/HEAD badges with ahead/behind counts.
- **Commit table** — drag the Message, Author, Date, SHA and Changes headers to reorder them.
  Refs and Graph stay first. Right-click a header to show or hide Author, Date, SHA or Changes.
  Drag a divider to resize, or double-click a header to fit its content. Orca remembers column
  order, widths and visibility. When the table overflows, hover over it to see the horizontal
  scrollbar. The header and rows scroll together.
- **Changes column, hidden by default** — A cell then carries only the changed file
  count, with the full statistics (`N files changed, +X −Y`, WIP row included) in its tooltip. A
  hidden column asks the worker for no per-commit statistics, so history loads cost no extra diffs.
- **Branch filter & anchored loading** — all branches, current branch (HEAD) or a specific branch
  tip as the anchor. A specific branch hides the WIP row, selects its tip and keeps that tip's lane
  in full color while every other lane and row dims; all/current keep the plain window.
- **Searchable branch & repository pickers** — both toolbar dropdowns filter their options as you
  type (case-insensitive over the label or the value); arrow keys move the active option, Enter
  selects it, Escape or an outside press closes the list.
- **Search** — debounced search over messages, authors and SHA, with case-sensitive and regex
  toggles; invalid regex is flagged and no request is sent.
- **Change region** — grouped file tree with status letters (A/M/D/R/T) and a stat line. Clicking
  a file opens its diff in an Orca editor tab: a commit against its parent, or the working-tree
  diff with the side its group stands for (index or working tree).
- **WIP staging** — with the working-changes row selected the list splits into **Staged changes**
  and **Changes**, a file can appear in both, and each group head stages or unstages its whole
  group. A row discards (`↩`, after a confirmation that states whether a tracked file is
  restored or an untracked file is deleted), stages (`+`) or unstages (`−`); a directory row acts
  on every file below it, and a right-click offers Open changes, Stage/Unstage, Discard and Copy
  relative path. Conflict rows keep the read-only pair. The actions run on the host that owns the
  workspace, address any repository the workspace holds, and need host API 1.16: an older Orca
  hides them and keeps the read surface.
- **Commit box** — with the working-changes row selected, a message input sits above the two
  groups: type a message and **Commit** (⌘Enter / Ctrl+Enter), or press the generation icon to have
  the host summarize the staged changes with its own AI settings and put that text in the input.
  An empty index stages every changed file once before committing, a successful commit reloads the
  graph and selects the new commit, and a failure keeps the message and shows the host's reason.
  The box appears only where the host offers `git.commit` (host API 1.17) and commits into the
  repository the change list belongs to.
- **Live refresh** — Orca publishes `workspace.gitChanged` for the workspaces it hosts; the panel
  reloads the current page from it, and the toolbar refresh button stays the manual path. The
  panel also follows the focused workspace (`workspace.changed`): switching worktrees reloads the
  new workspace's root repository with a clean session, and a focused folder workspace shows a
  "not a Git workspace" empty state instead of reading it as a repository.

## Install

Check your Orca build before installing. The manifest's `engines.orca` minimum of `1.4.387`
is the installation floor. Loading the graph requires host API 1.19 or later with
`git.repoPage`, `git.branchPage`, `git.graphContext`, `git.history` and `editor.openDiff`.

| Feature | Required host support | Upstream PR |
| --- | --- | --- |
| Commit graph and history | `git.history` and the Git query APIs | [#53130](https://github.com/stablyai/orca/pull/53130) |
| File diffs (also required to load the graph) | `editor.openDiff` | [#53727](https://github.com/stablyai/orca/pull/53727) |
| Fetch, pull and branch actions | `git.fetch` and the Git write APIs | [#54847](https://github.com/stablyai/orca/pull/54847) |
| Stage, unstage, discard and commit | `git.stage` (API 1.16) and `git.commit` (API 1.17) | [#61314](https://github.com/stablyai/orca/pull/61314) |

The panel hides unsupported write actions. Showing and copying the focused workspace path
also requires `workspace.readContext` with `includePath` (host API 1.18).

On a compatible build, install `cfqlilei.git-graph-panel` from GitHub:

```bash
orca plugin install https://github.com/cfqlilei/orca-git-graph-plugin.git#vX.Y.Z
```

Replace `vX.Y.Z` with a release tag or omit `#vX.Y.Z` for the newest release.
The first install asks you to approve the `trusted-worker` plugin. Review the requested
access and follow Orca's `--approve <fingerprint>` prompt.

## Develop

The panel is an `html` panel: `src/view/` builds into the single self-contained
`panel.html` (React inlined), so the artifact must be rebuilt and committed with every view change.

```bash
node build.mjs                # rebuild panel.html from src/view (esbuild, React inlined)
orca plugin dev load .        # load this folder as a development plugin (approve once)
orca plugin open local.git-graph-panel --panel graph
orca plugin shot local.git-graph-panel --panel graph --out shot.png

orca plugin test .            # every *.test.mjs via the Node test runner (real git fixtures)
node --test "tests/*.test.mjs"  # the same suites without the Orca runtime
node tests/visual/panel-smoke.mjs  # headless light/dark screenshots of the built artifact
tsc -p .                      # type-check
orca plugin validate .        # manifest check
```

Layout: `src/logic/` and `src/state/` hold the pure logic (lane layout, scene building, search,
reducers, selectors), `src/host/api.mjs` the frame-API adapter, `src/view/` the React shell.
`orca plugin dev unload .` removes the development plugin.

## License

[MIT](LICENSE)
