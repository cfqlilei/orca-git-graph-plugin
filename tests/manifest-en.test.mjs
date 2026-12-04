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
    ...(m.contributes.settings ?? []).flatMap((setting, i) => [
      { field: `settings[${i}].title`, value: setting.title },
      { field: `settings[${i}].description`, value: setting.description },
      ...setting.enumLabels.map((label, j) => ({ field: `settings[${i}].enumLabels[${j}]`, value: label }))
    ])
  ]
  return out
}

test('TC-103-1 host-rendered static fields are non-empty and carry no Chinese', () => {
  const fields = staticTexts(manifest)
  assert(fields.length >= 3, 'expected name/description/panel title text to exist')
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
  assert.equal(manifest.engines.orca, '>=1.4.286', 'engines.orca floor')
  assert.equal(manifest.pluginApi, 1, 'pluginApi')
  assert.equal(manifest.main, 'worker/main.mjs', 'worker entry')
  const panel = manifest.contributes.panels[0]
  assert.equal(panel.id, 'graph', 'panel id')
  assert.equal(panel.icon, 'branch', 'panel icon')
  assert.equal(panel.entry, 'panel.html', 'panel entry')
  assert.equal(panel.ui, 'html', 'panel ui kind')
})

// ---- TC-007 (REQ-006): the capability surface and version track the editor-open-diff feature ----

test('TC-007-1 正常：workspace:write 能力、语义化版本与含 API 1.15 的 engines 门槛', () => {
  // Why: release bumps the manifest every tag; pinning one literal version here turned every
  // release into a red suite. The shape is what matters, not the number.
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'version must be semver X.Y.Z')
  assert.equal(manifest.engines.orca, '>=1.4.286')
  assert.equal(
    manifest.capabilities.some((capability) => capability.kind === 'workspace:write'),
    true,
    'opening editor diff tabs needs workspace:write'
  )
})

test('TC-007-2 边界：diffMode 设置项已随面板内 diff 一并删除', () => {
  assert.equal(manifest.contributes.settings, undefined, 'no settings are declared any more')
  assert.equal(JSON.stringify(manifest).includes('diffMode'), false, 'no diffMode residue in the manifest')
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

// ---- DP-20261201-11 (REQ-017): the executable-action release track ----

test('TC-012-1 正常：语义化版本、engines 覆盖 API 1.15 地板、capabilities 含 workspace:write', () => {
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'version must be semver X.Y.Z')
  assert.equal(manifest.engines.orca, '>=1.4.286')
  assert.equal(
    manifest.capabilities.some((capability) => capability.kind === 'workspace:write'),
    true,
    'write actions keep the workspace:write capability'
  )
})

test('TC-012-2 边界：description 不再声明只读，且仍为英文', () => {
  assert.equal(/read-only/i.test(manifest.description), false, '描述不得再含 read-only')
  assert.equal(manifest.description.trim() === '', false)
  assert.equal(hasChinese(manifest.description), false)
})
