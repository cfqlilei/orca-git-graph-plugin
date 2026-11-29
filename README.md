# Git Graph for Orca

A GitLens-style commit graph panel for [Orca](https://github.com/stablyai/orca). It shows the
branch topology of every git repository in your workspace, with a change region and an inline
diff for each commit — fully read-only, no writes to your repositories.

The panel UI follows Orca's UI language: English by default, with a complete Chinese pack
(`orca.env.locale`, BCP-47). Switching the Orca language applies the next time the panel opens.

## Features

- **Multi-repo discovery** — Orca's read-only git host API lists the git repositories inside the
  workspace (root included), so local, SSH and paired-server workspaces share one path; the root
  repository is selected by default.
- **Branch topology graph** — lane-based graph column with commit nodes, elbows and a WIP virtual
  row on top of HEAD; branch/tag/HEAD badges with ahead/behind counts.
- **Seven-column commit table** — date/time, refs, graph, message, author, change stats and a
  short SHA; column-width presets and collapse memory are persisted.
- **Branch filter & anchored loading** — all branches, current branch (HEAD) or a specific branch
  tip as the anchor, with the anchored row highlighted.
- **Search** — debounced search over messages, authors and SHA, with case-sensitive and regex
  toggles; invalid regex is flagged and no request is sent.
- **Change region** — grouped file tree with status letters (A/M/D/R/T), a stat line and a
  side-by-side / inline diff viewer with hunk slicing for large diffs.
- **Live refresh** — Orca publishes `workspace.gitChanged` for the workspaces it hosts; the panel
  reloads the current page from it, and the toolbar refresh button stays the manual path.

## Install

From the mirrored GitHub repository (publisher key `cfqlilei.git-graph-panel`):

```bash
orca plugin install https://github.com/cfqlilei/orca-git-graph-plugin.git#vX.Y.Z
```

Or from the internal Git server:

```bash
orca plugin install <your-git-host>/orca-git-graph-plugin.git#vX.Y.Z
```

The plugin runs as a `trusted-worker` plugin, so the first install asks for
`--approve <fingerprint>` (Orca prints it). Without a version tag Orca installs the newest
`vX.Y.Z` tag.

## Develop

No build step: Orca transpiles the TSX panel and the `.mjs` worker when they load.

```bash
orca plugin dev load .        # load this folder as a development plugin (approve once)
orca plugin open local.git-graph-panel --panel graph
orca plugin shot local.git-graph-panel --panel graph --out shot.png

orca plugin test .            # panel + worker suites via orca/testing (real git fixtures)
node --test "tests/*.test.mjs"  # pure-logic suites
tsc -p .                      # type-check against .orca/types (orca plugin types .)
orca plugin validate .        # manifest check
```

`orca plugin dev unload .` removes the development plugin.

## License

[MIT](LICENSE)
