// TC-103 manifest static fields are English (REQ-103): host-rendered text (name, description,
// panel title, settings title/description/enumLabels) carries no Chinese, while technical fields
// stay untouched. Manifest text has no dynamic translation hook (F-26), so English is the baseline.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(repoRoot, 'orca-plugin.json'), 'utf8'))

/** Whether a string contains a Chinese character. */
function hasChinese(value) {
  return /[一-鿿]/.test(value)
}

/** All host-rendered static text fields that must be English. */
function staticTexts(m) {
  const out = [
    { field: 'name', value: m.name },
    { field: 'description', value: m.description },
    ...m.contributes.panels.map((panel, i) => ({ field: `panels[${i}].title`, value: panel.title })),
    ...m.contributes.settings.flatMap((setting, i) => [
      { field: `settings[${i}].title`, value: setting.title },
      { field: `settings[${i}].description`, value: setting.description },
      ...setting.enumLabels.map((label, j) => ({ field: `settings[${i}].enumLabels[${j}]`, value: label }))
    ])
  ]
  return out
}

test('TC-103-1 host-rendered static fields are non-empty and carry no Chinese', () => {
  const fields = staticTexts(manifest)
  assert(fields.length >= 6, 'expected name/description/panel title and settings text to exist')
  const offenders = fields.filter((f) => typeof f.value !== 'string' || f.value.trim() === '' || hasChinese(f.value))
  assert.deepEqual(
    offenders.map((f) => f.field),
    [],
    `static fields must be non-empty English: ${offenders.map((f) => `${f.field}=${f.value}`).join(', ')}`
  )
})

test('TC-103-2 technical fields are unaffected by the translation', () => {
  assert.equal(manifest.manifestVersion, 2, 'manifestVersion')
  assert.equal(manifest.execution, 'trusted-worker', 'execution')
  assert.equal(manifest.id, 'git-graph-panel', 'plugin id')
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'version stays semver')
  assert.equal(manifest.engines.orca, '>=1.4.248', 'engines.orca floor')
  assert.equal(manifest.pluginApi, 1, 'pluginApi')
  assert.equal(manifest.main, 'worker/main.mjs', 'worker entry')
  const panel = manifest.contributes.panels[0]
  assert.equal(panel.id, 'graph', 'panel id')
  assert.equal(panel.icon, 'branch', 'panel icon')
  assert.equal(panel.entry, 'src/panel.tsx', 'panel entry')
  assert.equal(panel.ui, 'components', 'panel ui kind')
})

test('TC-103-3 the gate detects Chinese in any checked static field', () => {
  const mutilated = JSON.parse(JSON.stringify(manifest))
  mutilated.name = 'Git 分支图'
  const offenders = staticTexts(mutilated).filter((f) => hasChinese(f.value))
  assert(
    offenders.some((f) => f.field === 'name' && f.value === 'Git 分支图'),
    'a Chinese name must be flagged with its field name'
  )
})
