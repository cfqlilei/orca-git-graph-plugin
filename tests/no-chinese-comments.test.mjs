// TC-104 Chinese-residue gate (REQ-104/105): production code carries no Chinese at all (comments
// included), test files keep Chinese only inside string literals (fixture git data and zh-pack
// assertions), src/i18n.mjs is the exempted ZH pack module, and README.md is fully English.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const CHINESE = /[一-鿿]/
const SCANNED_EXT = new Set(['.mjs', '.mts', '.ts', '.tsx'])

/** Recursive file list under a directory. */
function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(...walk(full))
    } else if (SCANNED_EXT.has(entry.slice(entry.lastIndexOf('.')))) {
      out.push(full)
    }
  }
  return out
}

/** Strip string and regex literals from a source line, leaving comments and identifiers. */
function stripStrings(line) {
  return line
    .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '""')
    .replace(/\/(?:[^\/\\\n]|\\.)+\/[a-z]*/g, '//')
}

/** Production set: src/ and worker/ code, minus the ZH pack module and panel test suites. */
function productionFiles() {
  return [...walk(join(repoRoot, 'src')), ...walk(join(repoRoot, 'worker'))].filter(
    (file) => !file.endsWith('src/i18n.mjs') && !file.endsWith('.test.tsx')
  )
}

/** Test set: tests/ plus the TSX suites; only Chinese outside string literals is flagged. */
function testFiles() {
  return [...walk(join(repoRoot, 'tests')), ...walk(join(repoRoot, 'src')).filter((f) => f.endsWith('.test.tsx'))]
}

test('TC-104-1 production code and README carry no Chinese', () => {
  const offenders = []
  for (const file of productionFiles()) {
    const rel = file.slice(repoRoot.length + 1)
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (CHINESE.test(line)) {
        offenders.push(`${rel}:${i + 1}`)
      }
    })
  }
  assert.deepEqual(offenders, [], `Chinese residue in production files: ${offenders.join(', ')}`)

  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')
  assert.equal(readme.length > 200, true, 'README.md should exist with real content')
  assert.equal(CHINESE.test(readme), false, 'README.md must be fully English')
})

test('TC-104-2 exemptions: ZH pack module and in-string fixture/assertion Chinese stay legal', () => {
  // The ZH dictionary itself is the exempted module.
  assert.equal(CHINESE.test(readFileSync(join(repoRoot, 'src/i18n.mjs'), 'utf8')), true, 'pack fixture: ZH values exist')
  // Test files may keep Chinese inside string literals (fixture git data, zh-pack assertions).
  const offenders = []
  for (const file of testFiles()) {
    const rel = file.slice(repoRoot.length + 1)
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (CHINESE.test(stripStrings(line))) {
        offenders.push(`${rel}:${i + 1}`)
      }
    })
  }
  assert.deepEqual(offenders, [], `Chinese comments in test files: ${offenders.join(', ')}`)

  // Probe: a temp test file whose Chinese lives only in a string literal is NOT flagged.
  const probe = join(repoRoot, 'tests', '__tc104_probe_string.mjs')
  writeFileSync(probe, "// probe\nexport const fixture = '初始提交'\n")
  try {
    const flagged = readFileSync(probe, 'utf8').split('\n').filter((line) => CHINESE.test(stripStrings(line)))
    assert.deepEqual(flagged, [], 'in-string Chinese in test files must not be flagged')
  } finally {
    rmSync(probe)
  }
})

test('TC-104-3 the gate detects Chinese comments and production strings', () => {
  // Production probe: a Chinese comment in src/ is flagged.
  const prodProbe = join(repoRoot, 'src', '__tc104_probe_prod.mjs')
  writeFileSync(prodProbe, '// 中文的临时探针\nexport const x = 1\n')
  // Test probe: a Chinese comment in tests/ is flagged.
  const testProbe = join(repoRoot, 'tests', '__tc104_probe_comment.mjs')
  writeFileSync(testProbe, '// 中文的临时探针\nexport const y = 2\n')
  try {
    assert.equal(readFileSync(prodProbe, 'utf8').split('\n').some((l) => CHINESE.test(l)), true, 'production comment hit')
    assert.equal(
      readFileSync(testProbe, 'utf8').split('\n').some((l) => CHINESE.test(stripStrings(l))),
      true,
      'test comment hit'
    )
  } finally {
    rmSync(prodProbe)
    rmSync(testProbe)
  }
  assert.equal(statSync(prodProbe, { throwIfNoEntry: false }), undefined, 'probes are cleaned up')
  assert.equal(statSync(testProbe, { throwIfNoEntry: false }), undefined, 'probes are cleaned up')
})
