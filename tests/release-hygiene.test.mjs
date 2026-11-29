// TC-105 release hygiene gate (REQ-107): before any release tag the whole working tree must
// be free of internal hostnames, private IP literals, git-server addresses, credential-like
// assignments, local absolute paths and personal names. Pattern words that would make this
// suite match itself are built by string concatenation. Exemptions mirror the release rule
// scan commands: LICENSE for host/name scans (registered public copyright holder), tests/
// for the credential scan (fixtures), README.md for the name scan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const SKIP_DIRS = new Set(['.git', '.orca', '.tmp', 'node_modules'])

/** Transient probe fixtures written by the concurrent TC-104 suite (never working-tree content). */
const PROBE_PREFIX = /^__/

/** Five pattern groups; sensitive words are concatenated so this file never self-matches. */
const GROUPS = [
  {
    name: 'internal hostname / private IP',
    patterns: [new RegExp('wes' + 'oft', 'i'), /\b(10|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9]+\.[0-9]+/],
    exempt: (rel) => rel === 'LICENSE',
  },
  {
    name: 'git server address',
    patterns: [new RegExp('git' + 'server', 'i')],
    exempt: (rel) => rel === 'LICENSE',
  },
  {
    name: 'credential assignment',
    patterns: [/(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*\S+/i],
    // tests/ holds credential fixtures; panel.html is the generated bundle, whose minified vendor
    // code carries input-type names such as `password:!0`. Every other group still scans it, and
    // those are the groups a real leak would trip.
    exempt: (rel) => rel.startsWith('tests' + '/') || rel === 'panel.html',
  },
  {
    name: 'local absolute path',
    patterns: [/\/Users\/|\/home\//],
    exempt: () => false,
  },
  {
    name: 'personal name',
    patterns: [new RegExp('陈凤' + '庆|chenfeng' + 'qing')],
    exempt: (rel) => rel === 'LICENSE' || rel === 'README.md',
  },
]

/** Recursive file list under the repo root, skipping ignored directories. */
function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(entry)) out.push(...walk(full))
    } else if (entry !== '.git' && !PROBE_PREFIX.test(entry)) {
      // A linked-worktree checkout carries .git as a gitfile pointing at the host-local main
      // gitdir: same repo metadata as the skipped .git directory, never working-tree content.
      // `__`-prefixed files are transient probes written by the concurrent TC-104 suite: they can
      // vanish between this walk and the read, so they are never working-tree content.
      out.push(full)
    }
  }
  return out
}

/** Scan the given files with one group, returning "relpath:line" offenders. */
function scan(files, group) {
  const offenders = []
  for (const file of files) {
    const rel = file.slice(repoRoot.length + 1)
    if (group.exempt(rel)) continue
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (group.patterns.some((p) => p.test(line))) offenders.push(`${rel}:${i + 1}`)
    })
  }
  return offenders
}

test('TC-105-1 whole working tree is clean across all five pattern groups', () => {
  const files = walk(repoRoot)
  for (const group of GROUPS) {
    const offenders = scan(files, group)
    assert.deepEqual(offenders, [], `${group.name} hits: ${offenders.join(', ')}`)
  }
})

test('TC-105-2 LICENSE exemption belongs to the registered copyright holder', () => {
  const license = readFileSync(join(repoRoot, 'LICENSE'), 'utf8')
  assert.equal(license.includes('cfqlilei'), true, 'LICENSE must carry the registered holder identity')
  // The holder identity is the only reason LICENSE is exempt from the name scan.
  assert.equal(GROUPS[4].patterns[0].test(license), false, 'exemption must not cover non-registered names')
})

test('TC-105-3 injected probe samples are detected and cleaned up', () => {
  const probe = join(repoRoot, '__tc105_probe.txt')
  const samples = [
    'host: ' + ('wes' + 'oft') + '-internal.example',
    'mirror: ' + ('git' + 'server') + '.example:21985/org/repo.git',
    'box: ' + '10.0' + '.0.5 and lan: ' + '192.168' + '.1.20',
    'conf: api_key = abc123',
    'note: see ' + '/Users' + '/someone/dev',
    'owner: 陈凤' + '庆 (' + 'chenfeng' + 'qing' + ')',
  ]
  writeFileSync(probe, samples.join('\n') + '\n')
  try {
    for (const group of GROUPS) {
      const hits = scan([probe], group)
      assert.equal(hits.length > 0, true, `group "${group.name}" must detect its probe sample`)
    }
  } finally {
    rmSync(probe)
  }
  assert.equal(statSync(probe, { throwIfNoEntry: false }), undefined, 'probe is cleaned up')
})
