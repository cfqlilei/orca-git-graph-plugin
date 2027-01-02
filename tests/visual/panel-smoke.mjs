// Visual smoke check for the built panel.html (TC-013): loads the artifact in headless Chromium
// with a stubbed `window.orca` frame API, serves real worker answers through the real worker module
// over a real temp git fixture, and writes light/dark screenshots. This is a visual aid for
// review, not part of the unit suite (it needs the Playwright browsers).
// It also guards the change-region file list on the real artifact (the in-panel diff was removed
// in DP-20261130-04). Any failed check makes the script exit non-zero after printing the results.
// Usage: node tests/visual/panel-smoke.mjs [--out <dir>]
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'

const exec = promisify(execFile)
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(join(repoRoot, '..', 'orca', 'node_modules', 'playwright', 'index.js'))
const { chromium } = require('playwright')
/** Cached browser of this Playwright build (the default headless shell is not downloaded here). */
const CHROMIUM_PATH = join(
  process.env.HOME,
  'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
)

// ---- fixture repository (two branches + a merge + a dirty file) ----
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Tester',
  GIT_AUTHOR_EMAIL: 'tester@example.com',
  GIT_COMMITTER_NAME: 'Tester',
  GIT_COMMITTER_EMAIL: 'tester@example.com',
  GIT_AUTHOR_DATE: '2026-11-01T10:00:00+08:00',
  GIT_COMMITTER_DATE: '2026-11-01T10:00:00+08:00'
}
const git = async (dir, ...args) => (await exec('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV } })).stdout
/** Run git with a committer/author date override (the tag/remote-only commits sort below the rest). */
const gitDated = async (dir, date, ...args) =>
  (await exec('git', args, {
    cwd: dir,
    env: { ...process.env, ...GIT_ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
  })).stdout

async function makeFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'ggp-visual-'))
  await git(dir, 'init', '-b', 'main')
  await writeFile(join(dir, 'a.txt'), 'hello\nworld\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', 'Initial commit')
  const initialSha = (await git(dir, 'rev-parse', 'HEAD')).trim()
  await git(dir, 'commit', '--allow-empty', '-m', 'Mainline second commit')
  const mainlineSha = (await git(dir, 'rev-parse', 'HEAD')).trim()
  // The tag sits on the mainline row (a tag badge without a '+N'): the slash branch row below stays
  // a single branch badge, which the badge-press check needs once the pushed main tip adds a remote.
  await git(dir, 'tag', 'v1.0.0')
  // A long local branch with a slash stays a local branch (the panel classifies by its branch
  // list), so the refs width checks can observe the CSS ellipsis on a slash name.
  await git(dir, 'checkout', '-b', 'feature/very-long-branch-name-for-refs-cell')
  await writeFile(join(dir, 'b.txt'), 'feature\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', 'Feature work on a long branch')
  await git(dir, 'checkout', 'main')
  await git(dir, 'merge', '--no-ff', 'feature/very-long-branch-name-for-refs-cell', '-m', 'Merge feature branch')
  await writeFile(join(dir, 'release.txt'), 'release\n')
  await git(dir, 'add', 'release.txt')
  await git(dir, 'commit', '-m', 'Release [ready]')
  // A bare remote inside .git (never scanned as a workspace repo) makes main pushed, so its badge
  // carries the cloud icon; only main is pushed, so the long branch stays without a remote.
  await git(dir, 'init', '--bare', join(dir, '.git', 'remote.git'))
  await git(dir, 'remote', 'add', 'origin', join(dir, '.git', 'remote.git'))
  await git(dir, 'push', '-u', 'origin', 'main')
  // Refs-tone fixture (DP-20261201-05): a tag-only commit and a remote-only commit, so the panel
  // renders the success and neutral connector tones too. Both are empty and a month older, which
  // keeps them below the branch rows the row-order-sensitive checks above rely on.
  const olderDate = '2026-10-01T10:00:00+08:00'
  await git(dir, 'checkout', '-b', 'tag-holder')
  await gitDated(dir, olderDate, 'commit', '--allow-empty', '-m', 'Tagged release commit')
  await git(dir, 'tag', 'v0.9.0')
  await git(dir, 'checkout', 'main')
  await git(dir, 'checkout', '-b', 'remote-holder')
  await gitDated(dir, olderDate, 'commit', '--allow-empty', '-m', 'Remote tracking commit')
  await git(dir, 'update-ref', 'refs/remotes/origin/old', 'HEAD')
  await git(dir, 'checkout', 'main')
  await git(dir, 'branch', '-D', 'tag-holder', 'remote-holder')
  for (let index = 1; index <= 16; index++) {
    const base = index % 2 ? initialSha : mainlineSha
    const date = `2026-11-${String(index + 4).padStart(2, '0')}T10:00:00+08:00`
    await git(dir, 'checkout', '-b', `extra-tip-${index}`, base)
    await writeFile(join(dir, `extra-${index}.txt`), `extra ${index}\n`)
    await git(dir, 'add', `extra-${index}.txt`)
    await gitDated(dir, date, 'commit', '-m', `Extra tip ${index}`)
    await git(dir, 'tag', `v2.${index}.0`)
    await git(dir, 'checkout', 'main')
    await git(dir, 'branch', '-D', `extra-tip-${index}`)
  }
  await git(dir, 'branch', 'review/isolated', 'v2.9.0')
  await writeFile(join(dir, 'a.txt'), 'hello\ndirty\n')
  // One untracked file: the changes group then holds a modified and an untracked row, which the
  // staging checks need to tell the row actions apart.
  await writeFile(join(dir, 'new.txt'), 'brand new\n')
  // Nested repository: the repository picker needs a second entry to prove a switch reloads the
  // panel and resets the branch filter; a distinct branch name proves the header branch follows it.
  const sub = join(dir, 'sub')
  await mkdir(sub)
  await git(sub, 'init', '-b', 'sub-trunk')
  await writeFile(join(sub, 'sub.txt'), 'sub\n')
  await git(sub, 'add', '.')
  await git(sub, 'commit', '-m', 'Sub repo commit')
  return dir
}

/** Worker router over the real worker module and a real git fixture (shared test support). */
async function makeRouter(root) {
  const { createWorkerRouter } = await import(join(repoRoot, 'tests', 'panel-support.mjs'))
  const router = createWorkerRouter(root)
  const request = (name, input) => router.handler(name, input)
  request.calls = router.calls
  request.hostCalls = router.hostCalls
  return request
}

/** Frame stub installed before the panel bundle runs: answers host calls from the router. */
function frameStubScript(locale = 'en') {
  return `
  (() => {
    const listeners = new Map()
    const post = (event, payload) => {
      const set = listeners.get(event)
      if (set) for (const fn of set) fn(payload)
    }
    window.__dispatch = post
    // Gesture copy probe: the panel copies through a hidden textarea + execCommand('copy');
    // record each copied text and keep the command answer controllable for the failure path.
    const copyProbe = { texts: [], result: true }
    window.__copyProbe = copyProbe
    const execCommand = document.execCommand.bind(document)
    document.execCommand = (command) => {
      if (command === 'copy') {
        const textarea = [...document.querySelectorAll('body > textarea')].find(
          (node) => node.style.position === 'fixed' && node.style.opacity === '0'
        )
        copyProbe.texts.push(textarea ? textarea.value : '')
        return copyProbe.result
      }
      return execCommand(command)
    }
    // A restore page seeds the map through an earlier init script (the panel reads storage once at
    // startup, so a reopened page with the persisted value is the reload-restore case).
    const storage = new Map(Object.entries(window.__seedStorage || {}))
    const errors = []
    window.__errors = errors
    // Read-only view of the storage map for the visual checks (persistence assertions only)
    window.__storage = Object.freeze({ get: (key) => storage.get(key) })
    window.orca = Object.freeze({
      api: { major: 1, minor: 12 },
      locale: ${JSON.stringify(locale)},
      host: {
        has: (name) => name === 'plugin.request' || name === 'workspace.readContext' || name === 'git.history',
        call: async (method, params) => {
          try {
            if (method === 'workspace.readContext') return { workspaceId: 'ws-visual', branch: 'main', displayName: 'fixture', terminals: [] }
            if (method === 'plugin.request') {
              const answer = await window.__request(params.name, params.input)
              return { output: answer }
            }
            if (method === 'storage.get') return { value: storage.get(params.key) }
            if (method === 'storage.set') { storage.set(params.key, params.value); return { ok: true } }
            if (method === 'settings.get') return { settings: {} }
            if (method === 'settings.set') return { ok: true }
            throw Object.assign(new Error('unsupported ' + method), { code: 'unknown_method' })
          } catch (error) {
            errors.push(String(error && error.message || error))
            throw error
          }
        }
      },
      on: (event, handler) => {
        const set = listeners.get(event) || new Set()
        set.add(handler)
        listeners.set(event, set)
        return { dispose: () => set.delete(handler) }
      },
      storage: {
        get: async (key) => storage.get(key),
        set: async (key, value) => { storage.set(key, value) }
      },
      settings: {
        get: async () => ({}),
        set: async () => undefined
      }
    })
  })()
  `
}

/**
 * Measured region-splitter state (DP-20261209-02, TC-005): both region heights, the visual gap
 * between them, the separator semantics and the persisted ratio the storage stub holds.
 * @param {import('playwright').Page} page panel page
 */
async function regionSplitStats(page) {
  return page.evaluate(() => {
    const split = document.querySelector('.region-split')
    const upper = document.querySelector('.upper-region')
    const lower = document.querySelector('.lower-region')
    if (split === null || upper === null || lower === null) {
      return null
    }
    const upperRect = upper.getBoundingClientRect()
    const lowerRect = lower.getBoundingClientRect()
    const splitRect = split.getBoundingClientRect()
    return {
      upperPx: upperRect.height,
      lowerPx: lowerRect.height,
      gapPx: lowerRect.top - upperRect.bottom,
      splitY: splitRect.top + splitRect.height / 2,
      role: split.getAttribute('role'),
      orientation: split.getAttribute('aria-orientation'),
      valueNow: Number(split.getAttribute('aria-valuenow')),
      valueMin: Number(split.getAttribute('aria-valuemin')),
      valueMax: Number(split.getAttribute('aria-valuemax')),
      focusable: split.tabIndex === 0,
      stored: window.__storage.get('layout.regionSplit') ?? null
    }
  })
}

const themeTokens = {
  dark: {
    background: '#0a0a0a', foreground: '#f0f0f0', card: '#171717', popover: 'rgb(23, 23, 23)',
    primary: '#e5e5e5', 'primary-foreground': '#171717', muted: 'rgb(38, 38, 38)', 'muted-foreground': '#acacac',
    input: 'rgb(255 255 255 / 0.15)', accent: '#404040', border: 'rgb(255 255 255 / 0.07)', ring: 'rgb(115, 115, 115)', destructive: '#ff6568'
  },
  light: {
    background: '#fff', foreground: '#0a0a0a', card: '#fff', popover: 'rgb(255, 255, 255)',
    primary: '#171717', 'primary-foreground': '#fafafa', muted: 'rgb(245, 245, 245)', 'muted-foreground': '#696969',
    input: '#e5e5e5', accent: '#f5f5f5', border: '#e5e5e5', ring: 'rgb(161, 161, 161)', destructive: '#e40014'
  }
}

function themeStyle(scheme) {
  return Object.entries(themeTokens[scheme]).map(([key, value]) => `--orca-${key}:${value}`).join(';')
}

async function serveArtifact(page, scheme, search = '') {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8').replace(
    '<html>',
    `<html class="${scheme}" style="${themeStyle(scheme)}">`
  )
  const url = 'https://panel.test/index.html' + search
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto(url)
}

async function checkFooterVersion(page, scheme, path) {
  const dev = scheme === 'dark'
  const version = JSON.parse(readFileSync(join(repoRoot, 'orca-plugin.json'), 'utf8')).version
  const expected = 'v' + version + (dev ? '-dev' : '')
  const badge = page.locator('.location-row .location-version')
  await page.locator('.location-toggle').waitFor({ timeout: 5000 })
  assert.deepEqual(await badge.allTextContents(), [expected])
  await badge.hover()
  const title = await badge.getAttribute('title')
  assert.ok(title?.includes(expected))
  assert.match(title, /\b[a-f0-9]{7,12}\b/i)
  assert.match(title, /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/)
  await page.evaluate(success => { window.__copyProbe.result = success }, dev)
  await page.locator('.location-row .location-copy').click()
  assert.equal(await page.evaluate(() => {
    window.__copyProbe.result = true
    return window.__copyProbe.texts.pop()
  }), path)
  assert.ok(await badge.evaluate(node => {
    const row = node.parentElement
    const feedback = row.querySelector('.location-feedback')
    const toggle = row.querySelector('.location-toggle')
    const rect = node.getBoundingClientRect()
    return feedback && feedback.getBoundingClientRect().right <= rect.left &&
      rect.right <= toggle.getBoundingClientRect().left && node.scrollWidth <= node.clientWidth &&
      row.scrollWidth <= row.clientWidth && row.clientHeight === toggle.offsetHeight &&
      getComputedStyle(node).color === getComputedStyle(row).color
  }))
}

async function chooseMainline(page, label, sha) {
  await page.click('[aria-label="Mainline"]')
  await page.fill('.search-select-input', label)
  await page.waitForFunction(() => document.querySelectorAll('.search-select-option').length === 1)
  await page.keyboard.press('Enter')
  await waitForTip(page, sha)
}

async function waitForTip(page, sha) {
  await page.waitForFunction(target => {
    const row = document.querySelector('.table-row.selected')
    if (row?.dataset.rowSha !== target || document.querySelector('.selected-commit code')?.textContent !== target.slice(0, 7)) return false
    const visible = row.getBoundingClientRect()
    return visible.top >= document.querySelector('.table-head').getBoundingClientRect().bottom - 1 &&
      visible.bottom <= document.querySelector('.upper-body').getBoundingClientRect().bottom + 1
  }, sha, { timeout: 10000 })
  await page.waitForSelector('.file-area .file-row', { timeout: 5000 })
}

async function makePagedFixture(parent) {
  const dir = join(parent, '.git', 'mainline-fixture')
  const nested = 'deep/tree/' + 'long-name-'.repeat(14) + '.txt'
  await mkdir(join(dir, 'deep', 'tree'), { recursive: true })
  await git(dir, 'init', '-b', 'main')
  await writeFile(join(dir, nested), 'before\n'.repeat(127))
  await writeFile(join(dir, 'removed.txt'), 'discard\n'.repeat(12))
  await writeFile(join(dir, 'short.txt'), 'old\n')
  await git(dir, 'add', '.')
  await gitDated(dir, '2026-09-01T10:00:00+08:00', 'commit', '-m', 'Common base')
  await git(dir, 'checkout', '-b', 'review/older')
  await writeFile(join(dir, nested), 'after\n')
  await git(dir, 'rm', 'removed.txt')
  await writeFile(join(dir, 'added.txt'), 'new\n'.repeat(105))
  await git(dir, 'add', '.')
  await gitDated(dir, '2026-10-01T10:00:00+08:00', 'commit', '-m', 'Separate review tip')
  const tip = (await git(dir, 'rev-parse', 'HEAD')).trim()
  await git(dir, 'checkout', 'main')
  const base = (await git(dir, 'rev-parse', 'HEAD')).trim()
  const history = Array.from({ length: 207 }, (_, index) => {
    const subject = `History ${index}`
    return `commit refs/heads/main\ncommitter ${GIT_ENV.GIT_COMMITTER_NAME} <${GIT_ENV.GIT_COMMITTER_EMAIL}> ${1793500000 + index} +0800\ndata ${subject.length}\n${subject}\n${index ? '' : 'from ' + base + '\n'}\n`
  })
  const imports = exec('git', ['fast-import', '--quiet'], { cwd: dir, env: { ...process.env, ...GIT_ENV } })
  imports.child.stdin.end(history.join(''))
  await imports
  await writeFile(join(dir, 'head.txt'), 'tip\n')
  await git(dir, 'add', 'head.txt')
  await git(dir, 'commit', '-m', 'Actual checked out tip')
  const head = (await git(dir, 'rev-parse', 'HEAD')).trim()
  await writeFile(join(dir, nested), 'staged\n')
  await writeFile(join(dir, 'staged.txt'), 'new\n'.repeat(105))
  await git(dir, 'add', nested, 'staged.txt')
  await writeFile(join(dir, 'short.txt'), 'changed\n'.repeat(13))
  await rm(join(dir, 'removed.txt'))
  return { dir, tip, head }
}

/**
 * Clean fixture for the branch-badge switch flow (DP-20261221-03): a current main tip carrying an
 * extra local branch, a tag and a remote ref in its expanded list, a non-current local branch with
 * its own badge, a tag-only commit, a remote-only commit and no working-tree changes.
 */
async function makeSwitchFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'ggp-switch-'))
  await git(dir, 'init', '-b', 'main')
  await writeFile(join(dir, 'a.txt'), 'base\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', 'Switch base commit')
  const baseSha = (await git(dir, 'rev-parse', 'HEAD')).trim()
  await git(dir, 'tag', 'v1.0.0')
  await git(dir, 'checkout', '-b', 'feature/switch-target')
  await writeFile(join(dir, 'feature.txt'), 'feature\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', 'Feature branch commit')
  const featureSha = (await git(dir, 'rev-parse', 'HEAD')).trim()
  await git(dir, 'checkout', 'main')
  // A remote-only commit: its decoration carries only origin/old once the holder branch is removed.
  await git(dir, 'checkout', '-b', 'remote-holder')
  await gitDated(dir, '2026-10-01T10:00:00+08:00', 'commit', '--allow-empty', '-m', 'Remote tracking commit')
  await git(dir, 'update-ref', 'refs/remotes/origin/old', 'HEAD')
  await git(dir, 'checkout', 'main')
  await git(dir, 'branch', '-D', 'remote-holder')
  // Main tip: HEAD -> main plus a local branch, a tag and a remote ref in the '+N' expanded list.
  await writeFile(join(dir, 'm.txt'), 'main\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', 'Main tip commit')
  const tipSha = (await git(dir, 'rev-parse', 'HEAD')).trim()
  await git(dir, 'branch', 'review/local', tipSha)
  await git(dir, 'tag', 'v2.0.0', tipSha)
  await git(dir, 'update-ref', 'refs/remotes/origin/main', tipSha)
  return { dir, baseSha, featureSha, tipSha }
}

/** Poll one Node-side predicate (browser-exposed callbacks) until it returns a truthy value. */
async function waitUntil(predicate, message, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = predicate()
    if (value) {
      return value
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(message)
}

/**
 * Branch-badge switch flow (DP-20261221-03, TC-002..TC-006): runs on its own clean fixture and page
 * so the shared dirty light/dark fixture above is never mutated. The page's branch.switch request
 * can be held so the confirm dialog's busy lock is observable.
 * @param {import('playwright').Browser} browser
 * @param {{dir: string, baseSha: string, featureSha: string, tipSha: string}} fixture
 * @param {'dark'|'light'} scheme
 * @param {Array<object>} checks
 * @param {string} outDir screenshot directory
 */
async function checkSwitchBranchFlow(browser, fixture, scheme, checks, outDir) {
  const { dir, featureSha, tipSha } = fixture
  const request = await makeRouter(dir)
  let holdNextSwitch = false
  let gatedSwitch = null
  const page = await browser.newPage({ viewport: { width: 900, height: 1355 }, colorScheme: scheme })
  const consoleErrors = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(String(error)))
  await page.exposeFunction('__request', (name, input) => {
    if (name === 'branch.switch' && holdNextSwitch) {
      holdNextSwitch = false
      return new Promise((resolve, reject) => {
        gatedSwitch = {
          input,
          release: () => {
            gatedSwitch = null
            return request(name, input).then(resolve, reject)
          }
        }
      })
    }
    return request(name, input)
  })
  await page.addInitScript(frameStubScript())
  await serveArtifact(page, scheme)
  await page.waitForSelector('.table-row', { timeout: 15000 })
  const rowOf = (message) =>
    page.locator('.table-row', { has: page.locator('.message-cell', { hasText: message }) })
  const badgeOf = (message) => rowOf(message).locator('.badge-primary')
  const menuItems = () => page.locator('.row-menu .popup-menu-item').allTextContents()
  const closeMenu = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelectorAll('.row-menu').length === 0, undefined, { timeout: 5000 })
  }
  const branchNow = async () => (await git(dir, 'branch', '--show-current')).trim()
  const switchItemName = 'Switch to feature/switch-target'
  await rowOf('Feature branch commit').waitFor({ timeout: 10000 })
  await rowOf('Main tip commit').waitFor({ timeout: 5000 })
  await rowOf('Switch base commit').waitFor({ timeout: 5000 })
  await rowOf('Remote tracking commit').waitFor({ timeout: 5000 })

  // AC-001 / AC-007: badge right-click menu visibility by primary badge kind.
  await badgeOf('Feature branch commit').click({ button: 'right' })
  await page.waitForSelector('.row-menu', { timeout: 5000 })
  const badgeMenu = await menuItems()
  await page.screenshot({ path: join(outDir, `switch-menu-${scheme}.png`) })
  const badgeSelected = await page.evaluate(() => document.querySelector('.table-row.selected')?.dataset.rowSha ?? '')
  await closeMenu()
  checks.push({
    name: `${scheme} local branch badge right-click offers switch for non-current branch`,
    ok: badgeMenu.includes(switchItemName) && badgeSelected === featureSha,
    detail: { items: badgeMenu, selected: badgeSelected, featureSha }
  })
  if (!badgeMenu.includes(switchItemName)) {
    // Old build: the dialog flow below depends on the menu entry; leave the failure recorded.
    checks.push({ name: `${scheme} switch flow console`, ok: consoleErrors.length === 0, detail: consoleErrors })
    await page.close()
    return
  }
  const excluded = {}
  for (const [label, message] of [
    ['current', 'Main tip commit'],
    ['tag', 'Switch base commit'],
    ['remote', 'Remote tracking commit']
  ]) {
    await badgeOf(message).click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    excluded[label] = (await menuItems()).filter((item) => item.startsWith('Switch to '))
    await closeMenu()
  }
  // A plain row-body right-click (message cell) carries no switch item.
  await rowOf('Feature branch commit').locator('.message-cell').click({ button: 'right' })
  await page.waitForSelector('.row-menu', { timeout: 5000 })
  excluded.plainRow = (await menuItems()).filter((item) => item.startsWith('Switch to '))
  await closeMenu()
  checks.push({
    name: `${scheme} current/tag/remote badges and plain rows omit the switch item`,
    ok: Object.values(excluded).every((items) => items.length === 0),
    detail: excluded
  })

  // AC-002: expanded list right-click keeps the list and selects the row; local branch shows the
  // switch item, remote and tag entries do not.
  await rowOf('Feature branch commit').locator('.message-cell').click()
  await page.waitForFunction(
    (sha) => document.querySelector('.table-row.selected')?.dataset.rowSha === sha,
    featureSha,
    { timeout: 5000 }
  )
  const tipMore = rowOf('Main tip commit').locator('.badge-more')
  await tipMore.click()
  await page.waitForSelector('.refs-expanded .expanded-ref', { timeout: 5000 })
  const expandedLabels = await page.locator('.refs-expanded .expanded-ref').allTextContents()
  await page.locator('.refs-expanded .expanded-ref', { hasText: 'review/local' }).click({ button: 'right' })
  await page.waitForSelector('.row-menu', { timeout: 5000 })
  const localRefItems = await menuItems()
  const localRefState = await page.evaluate(() => ({
    selected: document.querySelector('.table-row.selected')?.dataset.rowSha ?? '',
    expanded: document.querySelectorAll('.refs-expanded').length
  }))
  await closeMenu()
  const localRefAfterClose = await page.evaluate(() => document.querySelectorAll('.refs-expanded').length)
  checks.push({
    name: `${scheme} expanded local ref right-click offers switch and keeps the list open`,
    ok:
      localRefItems.includes('Switch to review/local') &&
      localRefState.selected === tipSha &&
      localRefState.expanded === 1 &&
      localRefAfterClose === 1,
    detail: { labels: expandedLabels, items: localRefItems, state: localRefState, afterClose: localRefAfterClose, tipSha }
  })
  const expandedExcluded = {}
  for (const [key, text] of [['remote', 'origin/main'], ['tag', 'tag: v2.0.0']]) {
    await page.locator('.refs-expanded .expanded-ref', { hasText: text }).click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    expandedExcluded[key] = (await menuItems()).filter((item) => item.startsWith('Switch to '))
    await closeMenu()
  }
  checks.push({
    name: `${scheme} expanded remote and tag refs omit the switch item`,
    ok:
      Object.values(expandedExcluded).every((items) => items.length === 0) &&
      expandedLabels.some((label) => label.includes('origin/main')) &&
      expandedLabels.some((label) => label.includes('tag: v2.0.0')),
    detail: { labels: expandedLabels, expandedExcluded }
  })
  await tipMore.click()
  await page.waitForFunction(() => document.querySelectorAll('.refs-expanded').length === 0, undefined, { timeout: 5000 })

  // AC-003: dirty workspace (untracked file) shows a warning, never the confirm dialog or a switch.
  const switchesBeforeDirty = request.calls.filter((call) => call.name === 'branch.switch').length
  await writeFile(join(dir, 'untracked-switch.txt'), 'dirty\n')
  await page.locator('button[aria-label="Refresh"]').click()
  await page.waitForSelector('.table-row.wip', { timeout: 10000 })
  await badgeOf('Feature branch commit').click({ button: 'right' })
  await page.waitForSelector('.row-menu', { timeout: 5000 })
  await page.locator('.row-menu .popup-menu-item', { hasText: switchItemName }).click()
  await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 })
  const dirtyDialog = await page.evaluate(() => ({
    title: document.querySelector('.dialog .dialog-title')?.textContent ?? '',
    body: document.querySelector('.dialog .dialog-body')?.textContent ?? '',
    buttons: [...document.querySelectorAll('.dialog .dialog-actions button')].map((button) => button.textContent ?? ''),
    dialogs: document.querySelectorAll('.dialog').length,
    inputs: document.querySelectorAll('.dialog input').length
  }))
  await page.screenshot({ path: join(outDir, `switch-warning-${scheme}.png`) })
  const switchesAfterDirty = request.calls.filter((call) => call.name === 'branch.switch').length
  const hostSwitchAfterDirty = request.hostCalls.filter((call) => call.method === 'git.switchBranch').length
  const dirtyBranch = await branchNow()
  checks.push({
    name: `${scheme} dirty workspace warns without confirm or host switch`,
    ok:
      dirtyDialog.dialogs === 1 &&
      dirtyDialog.title === 'Cannot switch branch' &&
      dirtyDialog.body.includes('1 uncommitted changes') &&
      dirtyDialog.body.includes('untracked') &&
      JSON.stringify(dirtyDialog.buttons) === JSON.stringify(['Confirm']) &&
      dirtyDialog.inputs === 0 &&
      switchesAfterDirty === switchesBeforeDirty &&
      hostSwitchAfterDirty === 0 &&
      dirtyBranch === 'main',
    detail: { dialog: dirtyDialog, switchesAfterDirty, hostSwitchAfterDirty, dirtyBranch }
  })
  await page.click('.dialog .dialog-actions button')
  await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 5000 })
  await rm(join(dir, 'untracked-switch.txt'), { force: true })
  await page.locator('button[aria-label="Refresh"]').click()
  await page.waitForFunction(() => document.querySelectorAll('.table-row.wip').length === 0, undefined, { timeout: 10000 })

  // AC-004: clean workspace asks for confirmation; Cancel, Escape and overlay close without switching.
  const openSwitchConfirm = async () => {
    await badgeOf('Feature branch commit').click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    await page.locator('.row-menu .popup-menu-item', { hasText: switchItemName }).click()
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 })
  }
  const switchesBeforeCancel = request.calls.filter((call) => call.name === 'branch.switch').length
  await openSwitchConfirm()
  const confirmDialog = await page.evaluate(() => ({
    title: document.querySelector('.dialog .dialog-title')?.textContent ?? '',
    body: document.querySelector('.dialog .dialog-body')?.textContent ?? '',
    buttons: [...document.querySelectorAll('.dialog .dialog-actions button')].map((button) => button.textContent ?? ''),
    dialogs: document.querySelectorAll('.dialog').length
  }))
  await page.screenshot({ path: join(outDir, `switch-confirm-${scheme}.png`) })
  await page.locator('.dialog .dialog-actions button', { hasText: 'Cancel' }).click()
  await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 5000 })
  const branchAfterCancel = await branchNow()
  await openSwitchConfirm()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 5000 })
  await openSwitchConfirm()
  await page.locator('.dialog-overlay').click({ position: { x: 4, y: 4 } })
  await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 5000 })
  const afterCancel = {
    branch: await branchNow(),
    switches: request.calls.filter((call) => call.name === 'branch.switch').length
  }
  checks.push({
    name: `${scheme} clean workspace confirm dialog cancels without switching`,
    ok:
      confirmDialog.dialogs === 1 &&
      confirmDialog.title === 'Switch branch' &&
      confirmDialog.body === 'Switch to branch feature/switch-target?' &&
      JSON.stringify(confirmDialog.buttons) === JSON.stringify(['Cancel', 'Confirm']) &&
      branchAfterCancel === 'main' &&
      afterCancel.branch === 'main' &&
      afterCancel.switches === switchesBeforeCancel,
    detail: { confirmDialog, branchAfterCancel, afterCancel, switchesBeforeCancel }
  })

  // AC-006: host refusal closes the confirm dialog and shows the single-button warning without a
  // duplicate danger notice; Escape and the overlay both close the warning.
  await writeFile(join(dir, '.git', 'MERGE_HEAD'), `${tipSha}\n`)
  const rejectSwitch = async () => {
    await openSwitchConfirm()
    await page.click('.dialog .dialog-actions button:nth-child(2)')
    await page.waitForFunction(
      () => document.querySelector('.dialog .dialog-title')?.textContent === 'Cannot switch branch',
      undefined,
      { timeout: 5000 }
    )
  }
  await rejectSwitch()
  const rejectDialog = await page.evaluate(() => ({
    title: document.querySelector('.dialog .dialog-title')?.textContent ?? '',
    body: document.querySelector('.dialog .dialog-body')?.textContent ?? '',
    buttons: [...document.querySelectorAll('.dialog .dialog-actions button')].map((button) => button.textContent ?? ''),
    dialogs: document.querySelectorAll('.dialog').length,
    dangerNotices: [...document.querySelectorAll('.notice.danger')].map((notice) => notice.textContent ?? '')
  }))
  const rejectBranch = await branchNow()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 5000 })
  await rejectSwitch()
  await page.locator('.dialog-overlay').click({ position: { x: 4, y: 4 } })
  await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 5000 })
  const rejectClosed = await page.evaluate(() => ({
    dialogs: document.querySelectorAll('[role="alertdialog"]').length,
    dangerNotices: document.querySelectorAll('.notice.danger').length
  }))
  await rm(join(dir, '.git', 'MERGE_HEAD'), { force: true })
  checks.push({
    name: `${scheme} host refusal closes confirm and shows the warning without a danger notice`,
    ok:
      rejectDialog.dialogs === 1 &&
      rejectDialog.title === 'Cannot switch branch' &&
      rejectDialog.body === 'Finish or abort the merge in progress before switching branches.' &&
      JSON.stringify(rejectDialog.buttons) === JSON.stringify(['Confirm']) &&
      rejectDialog.dangerNotices.length === 0 &&
      rejectBranch === 'main' &&
      rejectClosed.dialogs === 0 &&
      rejectClosed.dangerNotices === 0,
    detail: { rejectDialog, rejectBranch, rejectClosed }
  })

  // AC-005: confirmed switch locks the dialog while busy, runs the host checkout and refreshes.
  const switchesBeforeSuccess = request.calls.filter((call) => call.name === 'branch.switch').length
  holdNextSwitch = true
  await openSwitchConfirm()
  await page.click('.dialog .dialog-actions button:nth-child(2)')
  const held = await waitUntil(() => gatedSwitch, 'branch.switch request did not start')
  const busyState = await page.evaluate(() => ({
    dialogs: document.querySelectorAll('.dialog').length,
    buttons: [...document.querySelectorAll('.dialog .dialog-actions button')].map((button) => ({
      text: button.textContent ?? '',
      disabled: button.disabled
    }))
  }))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(100)
  await page.mouse.click(4, 4)
  await page.waitForTimeout(100)
  const busyLocked = await page.evaluate(() => document.querySelectorAll('.dialog').length)
  checks.push({
    name: `${scheme} confirm dialog stays locked while the switch request runs`,
    ok:
      busyState.dialogs === 1 &&
      busyState.buttons.length === 2 &&
      busyState.buttons.every((button) => button.disabled) &&
      busyLocked === 1,
    detail: { busyState, busyLocked }
  })
  await held.release()
  await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 10000 })
  await page.waitForFunction(
    () => [...document.querySelectorAll('.notice.accent')].some((notice) => notice.textContent?.includes('Switched to feature/switch-target.')),
    undefined,
    { timeout: 10000 }
  )
  await page.waitForFunction(
    () => document.querySelector('.region-branch-name')?.textContent === 'feature/switch-target',
    undefined,
    { timeout: 10000 }
  )
  const successState = await page.evaluate(() => ({
    notice: document.querySelector('.notice.accent')?.textContent ?? '',
    headerBranch: document.querySelector('.region-branch-name')?.textContent ?? '',
    dialogs: document.querySelectorAll('[role="alertdialog"]').length
  }))
  const successBranch = await branchNow()
  const successCalls = request.calls.filter((call) => call.name === 'branch.switch')
  await page.screenshot({ path: join(outDir, `switch-success-${scheme}.png`) })
  checks.push({
    name: `${scheme} confirmed switch reloads the graph and reports the new branch`,
    ok:
      successState.dialogs === 0 &&
      successState.notice.includes('Switched to feature/switch-target.') &&
      successState.headerBranch === 'feature/switch-target' &&
      successBranch === 'feature/switch-target' &&
      successCalls.length === switchesBeforeSuccess + 1 &&
      JSON.stringify(successCalls.at(-1)?.input) ===
        JSON.stringify({ workspaceId: 'ws-visual', repoKey: '', name: 'feature/switch-target' }),
    detail: { successState, successBranch, successCalls: successCalls.map((call) => call.input) }
  })
  checks.push({ name: `${scheme} switch flow console`, ok: consoleErrors.length === 0, detail: consoleErrors })
  await page.close()
}

async function verifyChangeAlignment(page, scheme, checks, outDir, mode) {
  for (const view of ['Tree', 'List']) {
    await page.getByRole('tab', { name: view }).click()
    await page.waitForSelector(`.view-tabs [aria-label="${view}"][aria-selected="true"]`)
    const measure = () => page.locator('.file-area .file-row').evaluateAll(rows => rows.map(row => {
      const textBox = el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return range.getBoundingClientRect()
      }
      const plus = row.querySelector('.added')
      const minus = row.querySelector('.removed')
      const status = row.querySelector('.status')
      const letter = textBox(status)
      const path = row.querySelector('.file-path')
      const buttons = [...row.querySelectorAll('.row-action')]
      return {
        group: row.closest('.change-group')?.querySelector('.group-head strong').textContent ?? 'history',
        values: [plus.textContent, minus.textContent, status.textContent],
        plus: textBox(plus).right,
        minus: textBox(minus).right,
        status: status.getBoundingClientRect().right,
        letterCenter: letter.left + letter.width / 2,
        sameSize: [plus, minus, status].every(el => getComputedStyle(el).fontSize === '12px'),
        middle: [plus, minus, status].every(el => {
          const rect = textBox(el)
          const bounds = row.getBoundingClientRect()
          return Math.abs(rect.top + rect.height / 2 - bounds.top - bounds.height / 2) <= 1
        }),
        count: buttons.length,
        actionEdge: buttons.at(-1)?.getBoundingClientRect().right,
        truncated: path.scrollWidth > path.clientWidth,
        overflow: row.scrollWidth - row.clientWidth
      }
    }))
    await page.mouse.move(1, 1)
    const rows = await measure()
    const same = key => Math.max(...rows.map(row => row[key])) - Math.min(...rows.map(row => row[key])) <= 0.5
    const wip = mode === 'wip'
    const expected = wip ? ['+1/-127/M', '+105/-0/A', '+13/-1/M', '+0/-12/D'] : ['+1/-127/M', '+105/-0/A', '+0/-12/D']
    const stable = []
    for (const target of wip ? ['Staged changes', 'Changes'] : ['history']) {
      const index = rows.findIndex(row => row.group === target)
      if (index < 0) continue
      const item = page.locator('.file-area .file-row').nth(index)
      await item.hover()
      const visibleActions = await item.locator('.row-action').evaluateAll(buttons => buttons.every(button => getComputedStyle(button).opacity === '1'))
      stable.push(visibleActions && JSON.stringify(await measure()) === JSON.stringify(rows))
    }
    checks.push({
      name: `${scheme} ${mode} ${view} file columns align and stay fixed on hover`,
      ok: rows.length === expected.length && expected.every(value => rows.some(row => row.values.join('/') === value)) &&
        same('plus') && same('minus') && same('status') && same('letterCenter') &&
        rows.some(row => row.truncated) && rows.every(row => row.sameSize && row.middle && row.overflow <= 1) &&
        (wip ? same('actionEdge') && rows.every(row => row.count === (row.group === 'Staged changes' ? 1 : 2)) :
          rows.every(row => row.count === 0)) && stable.length === (wip ? 2 : 1) && stable.every(Boolean),
      detail: { rows, stable }
    })
    await page.locator('.lower-region').screenshot({ path: join(outDir, `aligned-${mode}-${view.toLowerCase()}-${scheme}.png`) })
  }
}

async function checkPagedMainline(browser, fixture, scheme, checks, outDir) {
  const { dir, tip, head } = fixture
  const { createWorkerRouter } = await import(join(repoRoot, 'tests', 'panel-support.mjs'))
  const router = createWorkerRouter(dir)
  const page = await browser.newPage({ viewport: { width: 760, height: 1120 }, colorScheme: scheme })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.exposeFunction('__request', (name, input) => router.handler(name, input))
  await page.addInitScript(() => { window.__seedStorage = { 'layout.regionSplit': 0.55 } })
  await page.addInitScript(frameStubScript())
  await serveArtifact(page, scheme)
  await page.waitForSelector('.table-row.wip.selected')
  await page.waitForSelector('.change-group .file-row')
  await verifyChangeAlignment(page, scheme, checks, outDir, 'wip')
  const outside = await page.locator(`[data-row-sha="${tip}"]`).count()
  await page.fill('input.search', 'Actual checked out tip')
  await page.waitForFunction(() => document.querySelectorAll('.table-row').length === 1)
  const start = router.hostCalls.length
  await chooseMainline(page, 'review/older', tip)
  const history = router.hostCalls.slice(start).filter(call => call.method === 'git.history').map(call => call.params)
  const reveal = await page.evaluate(({ head, tip }) => {
    const rows = [...document.querySelectorAll('.table-row')]
    const lane = sha => Number(rows.find(row => row.dataset.rowSha === sha)?.querySelector('.graph-cell circle')?.getAttribute('cx'))
    return {
      selected: document.querySelector('.table-row.selected')?.dataset.rowSha,
      wip: rows.filter(row => row.classList.contains('wip')).length,
      targetLane: lane(tip),
      wipLane: lane('WIP'),
      headLane: lane(head),
      index: rows.findIndex(row => row.dataset.rowSha === tip),
      top: document.querySelector('.upper-body').scrollTop,
      search: document.querySelector('input.search').value
    }
  }, { head, tip })
  checks.push({
    name: `${scheme} selecting an older unmerged mainline loads the next page and reveals its actual tip`,
    ok: !outside && reveal.selected === tip && reveal.index > 200 && reveal.top > 0 && reveal.search === '' &&
      reveal.wip === 1 && reveal.targetLane === 11 && reveal.wipLane === reveal.headLane && reveal.headLane > 11 &&
      history.length >= 2 && history.every(query => query.refs === 'all') && history.some(query => query.skip === 200),
    detail: { reveal, history: history.map(({ skip, limit, refs }) => ({ skip, limit, refs })) }
  })
  await page.screenshot({ path: join(outDir, `paged-mainline-${scheme}.png`) })
  await verifyChangeAlignment(page, scheme, checks, outDir, 'history')
  await page.locator('.table-row.wip .message-cell').click()
  await page.waitForSelector('.table-row.wip.selected')
  await page.waitForSelector('.change-group .file-row')
  await chooseMainline(page, 'Current branch (HEAD)', head)
  const main = await page.evaluate(() => ({
    lane: document.querySelector('.table-row.selected .graph-cell circle').getAttribute('cx'),
    path: document.querySelector('.file-open')?.title,
    mainline: document.querySelector('[aria-label="Mainline"] .search-select-value').textContent
  }))
  checks.push({
    name: `${scheme} switch back to actual HEAD selects the commit and does not checkout`,
    ok: main.lane === '11' && main.path === 'head.txt' && main.mainline === 'Current branch (HEAD)' && !errors.length &&
      (await git(dir, 'rev-parse', 'HEAD')).trim() === head && (await git(dir, 'branch', '--show-current')).trim() === 'main',
    detail: { main, errors }
  })
  await page.close()
}

/**
 * Brightest (dark scheme) or darkest (light scheme) colour channel inside a screenshot region: the
 * thumb reads above the dark background and below the light one, so the check samples whichever
 * extreme the scheme makes the thumb move toward. Decoding runs in a blank page: the panel page is
 * the shipped artifact and must not gain test-only code.
 * @param decodePage blank page used as an image decoder
 * @param shot PNG buffer from page.screenshot()
 * @param region crop in CSS pixels (the smoke runs at device scale factor 1)
 * @param direction 'max' | 'min' channel to measure
 * @returns {Promise<number>}
 */
async function extremeChannel(decodePage, shot, region, direction) {
  return decodePage.evaluate(
    async ({ b64, x, y, width, height, pick }) => {
      const bytes = Uint8Array.from(atob(b64), (char) => char.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const { data } = context.getImageData(Math.round(x), Math.round(y), Math.round(width), Math.round(height))
      let extreme = pick === 'max' ? 0 : 255
      for (let i = 0; i < data.length; i += 4) {
        for (const channel of [data[i], data[i + 1], data[i + 2]]) {
          extreme = pick === 'max' ? Math.max(extreme, channel) : Math.min(extreme, channel)
        }
      }
      return extreme
    },
    { b64: shot.toString('base64'), ...region, pick: direction }
  )
}

async function checkConnectorPixels(page, browser, scheme, checks, scale, outDir) {
  const sample = await page.locator('.table-row:not(.wip) .refs-link').evaluateAll(links => {
    for (const link of links) {
      const rect = link.getBoundingClientRect()
      const edge = link.parentElement.getBoundingClientRect().right
      if (edge - rect.left >= 5 && rect.top > 4 && rect.bottom < innerHeight - 4) {
        return { x: Math.round(edge) - 4, y: Math.floor(rect.top) - 3, color: getComputedStyle(link).backgroundColor }
      }
    }
  })
  assert.ok(sample, 'Expected at least one solid line to sample')
  const shot = await page.screenshot({
    clip: { x: sample.x, y: sample.y, width: 8, height: 8 },
    path: join(outDir, `connector-${scheme}-${scale}x.png`)
  })
  const decoder = await browser.newPage()
  const pixels = await decoder.evaluate(async ({ b64, scale }) => {
    const bytes = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
    ctx.drawImage(image, 0, 0)
    const column = x => {
      const rgba = ctx.getImageData(x, 0, 1, image.height).data
      const colors = Array.from({ length: image.height }, (_, y) => `rgb(${rgba.slice(y * 4, y * 4 + 3).join(', ')})`)
      return colors.flatMap((color, y) => color === colors[0] ? [] : [{ y, color }])
    }
    return { width: image.width, link: column(2 * scale), bridge: column(6 * scale) }
  }, { b64: shot.toString('base64'), scale })
  await decoder.close()
  checks.push({
    name: `${scheme} ${scale}x connector pixels match across the column gap`,
    ok: pixels.width === 8 * scale && pixels.link.length === scale && pixels.bridge.length === scale &&
      pixels.link.every(({ y, color }, i) => color === sample.color && pixels.bridge[i].color === color && pixels.bridge[i].y === y),
    detail: { expected: sample.color, ...pixels }
  })
}

async function checkColumnLayout(page, browser, request, scheme, checks, outDir) {
  await page.setViewportSize({ width: 980, height: 640 })
  const names = page.locator('.col-name')
  await names.nth(4).dragTo(names.nth(2), { targetPosition: { x: 12, y: 6 } })
  await page.waitForFunction(() => window.__storage.get('layout.columnOrder')?.[0] === 'datetime', null, { timeout: 5000 })
  const handle = await page.locator('.col-resize').nth(3).boundingBox()
  await page.mouse.move(handle.x + 3, handle.y + 8)
  await page.mouse.down()
  await page.mouse.move(handle.x + 203, handle.y + 8, { steps: 8 })
  await page.mouse.up()
  await page.waitForFunction(() => window.__storage.get('layout.colWidths')?.message > 0)
  const layout = target => target.evaluate(() => {
    const body = document.querySelector('.upper-body')
    const headers = [...document.querySelectorAll('.col-head')]
    const row = document.querySelector('.table-row:not(.wip)')
    return {
      names: headers.map(header => header.textContent.trim()).join(','),
      aligned: ['refs', 'graph', 'datetime', 'message', 'author', 'sha'].filter(id => row.querySelector('.' + id + '-cell'))
        .every((id, i) => Math.abs(row.querySelector('.' + id + '-cell').getBoundingClientRect().left - headers[i].getBoundingClientRect().left) < 1),
      width: row.querySelector('.message-cell').clientWidth,
      left: body.scrollLeft,
      overflow: body.scrollWidth - body.clientWidth
    }
  })
  const wide = await layout(page)
  await page.locator('.upper-body').hover()
  await page.mouse.wheel(160, 0)
  await page.waitForFunction(() => document.querySelector('.upper-body').scrollLeft > 0, null, { timeout: 5000 })
  const scrolled = await layout(page)
  await page.screenshot({ path: join(outDir, `columns-${scheme}-scroll.png`) })
  checks.push({
    name: `${scheme} 重排后调宽并横滚，表头与单元格同步`,
    ok: wide.names === 'Refs,Graph,Date,Message,Author,SHA' && wide.overflow > 0 && wide.aligned &&
      scrolled.left > wide.left && scrolled.names === wide.names && scrolled.aligned,
    detail: { wide, scrolled }
  })
  const toggleAuthor = async target => {
    await target.locator('.col-name').nth(2).click({ button: 'right' })
    await target.locator('.col-menu-item').filter({ hasText: /author/i }).click()
  }
  await toggleAuthor(page)
  await page.waitForFunction(() => window.__storage.get('layout.visibleColumns')?.author === false)
  const seed = await page.evaluate(() => Object.fromEntries(
    ['layout.visibleColumns', 'layout.columnOrder', 'layout.colWidths'].map(key => [key, window.__storage.get(key)])
  ))
  const reopened = await browser.newPage({ viewport: page.viewportSize(), colorScheme: scheme })
  await reopened.exposeFunction('__request', request)
  await reopened.addInitScript(value => { window.__seedStorage = value }, seed)
  await reopened.addInitScript(frameStubScript())
  await serveArtifact(reopened, scheme)
  await reopened.waitForSelector('.table-row:not(.wip)')
  const hidden = await layout(reopened)
  await toggleAuthor(reopened)
  await reopened.waitForSelector('.table-row:not(.wip) .author-cell')
  const restored = await layout(reopened)
  checks.push({
    name: `${scheme} 重新打开恢复列宽、顺序和作者显隐`,
    ok: hidden.names === 'Refs,Graph,Date,Message,SHA' && hidden.aligned && hidden.width === wide.width &&
      restored.names === wide.names && restored.aligned && restored.width === wide.width,
    detail: { hidden, restored }
  })
  await reopened.close()
}

async function checkFetchFeedback(browser, request, outDir) {
  const page = await browser.newPage({ viewport: { width: 480, height: 700 } })
  const gate = Promise.withResolvers()
  try {
    await page.exposeFunction('__request', async (name, input) => {
      if (name === 'repo.fetch') await gate.promise
      return request(name, input)
    })
    await page.addInitScript(frameStubScript('zh-CN'))
    await serveArtifact(page, 'dark')
    await page.waitForSelector('.table-row')
    const fetch = page.locator('.toolbar .fetch-button')
    const refresh = page.locator('.toolbar .icon-button:not(.fetch-button)')
    const tip = page.getByRole('tooltip')
    await page.clock.install()
    await page.clock.pauseAt(new Date(Date.now() + 1000))
    await fetch.hover()
    await page.clock.runFor(499)
    assert.equal(await tip.isVisible(), false)
    await refresh.hover()
    await page.clock.runFor(499)
    assert.equal(await tip.isVisible(), false)
    await page.clock.runFor(1)
    await tip.waitFor({ state: 'visible', timeout: 2000 })
    assert.equal(await tip.textContent(), '刷新（Refresh）')
    await fetch.hover()
    assert.equal(await tip.isVisible(), false)
    await page.clock.runFor(500)
    await tip.waitFor({ state: 'visible', timeout: 2000 })
    assert.equal(await tip.textContent(), '获取（Fetch）')
    await page.clock.resume()
    await fetch.click()
    await page.locator('.notice').getByText('正在获取…').waitFor({ timeout: 2000 })
    assert.equal(await fetch.isDisabled(), true)
    assert.equal(await fetch.locator('svg').evaluate(el => getComputedStyle(el).animationName), 'none')
    await page.mouse.move(0, 0)
    await fetch.hover()
    await tip.waitFor({ state: 'visible', timeout: 2000 })
    assert.match(await tip.textContent(), /获取（Fetch）.*正在获取/s)
    await page.screenshot({ path: join(outDir, 'fetch-busy.png') })
    gate.resolve()
    await page.locator('.notice').getByText('已获取。').waitFor({ timeout: 5000 })
  } finally {
    gate.resolve()
    await page.close()
  }
}

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(repoRoot, '.tmp', 'screenshot', '20261201')
await mkdir(outDir, { recursive: true })
const fixture = await makeFixture()
try {
  const request = await makeRouter(fixture)
  const pagedFixture = await makePagedFixture(fixture)
  const browser = await chromium.launch({ executablePath: CHROMIUM_PATH, headless: true })
  const results = []
  const checks = []
  await checkFetchFeedback(browser, request, outDir)
  for (const scheme of ['dark', 'light']) {
    const page = await browser.newPage({ viewport: { width: 900, height: 1355 }, colorScheme: scheme })
    await page.exposeFunction('__request', request)
    await page.addInitScript(frameStubScript())
    const consoleErrors = []
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    page.on('pageerror', (error) => consoleErrors.push(String(error)))
    await serveArtifact(page, scheme, scheme === 'dark' ? '?rev=dev-fixture' : '?rev=abcdef123456&extra=dev-fixture')
    // Wait until the first page of commits has drawn (the table rows appear)
    await page.waitForSelector('.table-row', { timeout: 15000 })
    const checkToolbarLayout = async () => {
      const layout = await page.locator('.toolbar').evaluate(bar => {
        const rect = selector => bar.querySelector(selector)?.getBoundingClientRect()
        const repo = rect('.repo-picker')
        const branch = rect('.branch-picker')
        const fetch = rect('.fetch-button')
        const refresh = rect('.toolbar-action .icon-button:not(.fetch-button)')
        const project = rect('.project-picker')
        const search = rect('.search-field')
        const style = getComputedStyle(bar)
        const usable = bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 6
        const right = Math.max(usable * 0.4, project ? 30 + 6 + 30 + 6 + 112 : 0)
        return {
          width: bar.clientWidth,
          heights: [repo, fetch, refresh, branch, search, project].filter(Boolean).map(rect => rect.height),
          aligned: repo.x === branch.x && repo.width === branch.width && fetch.x === search.x,
          rows: repo.y === fetch.y && fetch.y === refresh.y && branch.y === search.y && branch.y > repo.bottom,
          gaps: [fetch.x - repo.right, refresh.x - fetch.right, search.x - branch.right],
          actions: [fetch.width, refresh.width],
          split: Math.abs(repo.width - (usable - right)) < 0.1 && Math.abs(search.width - right) < 0.1,
          tail: project
            ? project.y === repo.y && project.width >= 112 && project.x - refresh.right === 6 &&
              Math.abs(project.right - search.right) < 0.1
            : search.right > refresh.right,
          overflow: bar.scrollWidth - bar.clientWidth
        }
      })
      checks.push({
        name: `${scheme} two-row toolbar at ${layout.width}px`,
        ok: layout.aligned && layout.rows && layout.heights.every(height => height === 32) && layout.gaps.every(gap => gap === 6) &&
          layout.split && layout.tail && layout.actions.every(width => width === 30) && layout.overflow === 0,
        detail: layout
      })
    }
    await page.setViewportSize({ width: 360, height: 900 })
    await page.waitForSelector('.table-row .sha-cell', { state: 'visible', timeout: 5000 })
    await checkToolbarLayout()
    await checkFooterVersion(page, scheme, fixture)
    const backgrounds = { dark: 'rgb(23, 23, 23)', light: 'color(srgb 0.980392 0.980392 0.980392)' }
    const narrow = await page.evaluate(() => ({
      width: document.getElementById('root').clientWidth,
      message: document.querySelector('.message-cell').clientWidth,
      graph: document.querySelector('.graph-cell').clientWidth,
      overflow: document.querySelector('.upper-body').scrollWidth - document.querySelector('.upper-body').clientWidth,
      padding: getComputedStyle(document.body).padding,
      background: getComputedStyle(document.body).backgroundColor
    }))
    checks.push({
      name: `${scheme} narrow panel theme and spacing`,
      ok: narrow.graph >= 44 && narrow.message >= 72 && narrow.overflow > 0 && narrow.width === 352 && narrow.padding === '12px 4px' && narrow.background === backgrounds[scheme],
      detail: narrow
    })
    await page.setViewportSize({ width: 900, height: 1355 })
    await page.waitForSelector('.table-row .sha-cell', { timeout: 5000 })
    await checkToolbarLayout()
    const toolbar = await page.evaluate(() => {
      const controls = document.querySelectorAll('.toolbar input.search, .toolbar-action > button, .toolbar .search-select-trigger')
      const colors = Array.from(controls, el => getComputedStyle(el).backgroundColor)
      const probe = document.createElement('span')
      document.body.append(probe)
      const resolve = color => {
        probe.style.backgroundColor = color
        return getComputedStyle(probe).backgroundColor
      }
      const expected = {
        rest: resolve('color-mix(in srgb, var(--orca-input) 45%, transparent)'),
        hover: resolve('color-mix(in srgb, var(--orca-input) 80%, transparent)'),
        field: resolve('var(--panel-input-bg)')
      }
      probe.remove()
      return { colors, expected }
    })
    const { colors, expected } = toolbar
    const hoverColors = []
    for (const selector of ['.repo-picker .search-select-trigger', '.branch-picker .search-select-trigger', 'input.search', '.fetch-button']) {
      const control = page.locator(selector).first()
      await control.hover()
      hoverColors.push(await control.evaluate(el => getComputedStyle(el).backgroundColor))
    }
    await page.mouse.move(1, 1)
    await page.keyboard.press('Tab')
    const searchFeedback = await page.locator('input.search').evaluate(el => {
      el.focus()
      const { outlineColor, outlineStyle } = getComputedStyle(el)
      el.blur()
      return { outlineColor, outlineStyle }
    })
    checks.push({
      name: `${scheme} toolbar surfaces and interaction priority`,
      ok: colors.length === 5 && colors.every(color => color === expected.rest) &&
        hoverColors.every(color => color === expected.hover) &&
        searchFeedback.outlineColor === themeTokens[scheme].ring && searchFeedback.outlineStyle === 'solid',
      detail: { toolbar, hoverColors, searchFeedback }
    })
    const initial = await page.evaluate(() => ({
      branch: document.querySelector('.branch-picker .search-select-value')?.textContent,
      selected: document.querySelector('.table-row.selected')?.dataset.rowSha,
      graph: document.querySelector('.graph-cell').clientWidth,
      max: Number(document.querySelectorAll('.col-resize')[1].getAttribute('aria-valuemax')),
      extraTools: document.querySelectorAll('.toolbar .toggle, .toolbar select, .toolbar .search-field ~ *').length,
      dimmed: document.querySelectorAll('.table-row.dimmed').length,
      rows: [...document.querySelectorAll('.table-row')].map(row => {
        const cell = row.querySelector('.graph-cell')
        const nodes = [...cell.querySelectorAll('svg circle')]
        const rect = nodes[0].getBoundingClientRect()
        return {
          message: row.classList.contains('wip') ? 'WIP' : row.querySelector('.message-cell').textContent,
          height: row.getBoundingClientRect().height,
          x: rect.left + rect.width / 2 - cell.getBoundingClientRect().left,
          radii: nodes.map(node => Number(node.getAttribute('r'))).join(','),
          fills: nodes.map(node => getComputedStyle(node).fill),
          stroke: getComputedStyle(nodes[0]).stroke
        }
      })
    }))
    const [wip, head, merge, feature, fork, root] = [
      'WIP', 'Release [ready]', 'Merge feature branch', 'Feature work on a long branch', 'Mainline second commit', 'Initial commit'
    ].map(message => initial.rows.find(row => row.message === message))
    const mainColor = scheme === 'dark' ? 'rgb(55, 148, 255)' : 'rgb(0, 122, 204)'
    checks.push({
      name: `${scheme} default mainline shows complete history with WIP, native nodes and a left-aligned first parent`,
      ok: initial.branch === 'Current branch (HEAD)' && !initial.extraTools && !initial.dimmed &&
        initial.graph === 132 && initial.max > 132 && initial.selected === 'WIP' &&
        initial.rows.length === 24 && initial.rows.every(row => row.height === 24) &&
        ['Extra tip 9', 'Tagged release commit', 'Remote tracking commit'].every(message => initial.rows.some(row => row.message === message)) &&
        [wip, head, merge, fork, root].every(row => row.x === 11) &&
        wip.message === 'WIP' && wip.fills[0] === 'none' && wip.stroke === mainColor &&
        head.message === 'Release [ready]' && head.radii === '6.5,1.5' && head.fills[0] === mainColor &&
        merge.message === 'Merge feature branch' && merge.radii === '4.5,2' && merge.fills[0] === mainColor &&
        [head, merge].every(row => row.fills[1] !== row.fills[0] && row.fills[1] !== 'none') &&
        feature.message === 'Feature work on a long branch' && feature.x > 11 && feature.x % 11 === 0 &&
        fork.message === 'Mainline second commit' && root.message === 'Initial commit' &&
        [feature, fork, root].every(row => row.radii === '3.5' && row.fills[0] !== 'none'),
      detail: initial
    })
    await page.screenshot({ path: join(outDir, `current-branch-${scheme}.png`) })
    // Commit-history header (DP-20261221-02 TC-005 / TC-007): the right-side branch cluster shows
    // the checked-out branch with its copy button, and the title appends the selected commit's
    // short SHA (WIP while the working-changes row is selected).
    const headerBranch = await page.evaluate(() => {
      const head = document.querySelector('.upper-region .region-head')
      const cluster = head?.querySelector('.region-branch') ?? null
      const name = cluster?.querySelector('.region-branch-name') ?? null
      const copy = cluster?.querySelector('button.icon-button') ?? null
      const sha = head?.querySelector('.region-sha') ?? null
      const icon = cluster?.querySelector('svg.lucide-git-branch') ?? null
      const branchRect = cluster?.getBoundingClientRect() ?? null
      const headerRect = head?.getBoundingClientRect() ?? null
      return {
        strong: head?.querySelector('strong')?.textContent ?? null,
        icon: icon !== null,
        iconHidden: icon?.getAttribute('aria-hidden') ?? null,
        copyIcon: copy?.querySelector('svg.lucide-copy') !== null && copy?.querySelector('svg.lucide-copy') !== undefined,
        name: name?.textContent ?? null,
        nameTitle: name?.getAttribute('title') ?? null,
        copyTitle: copy?.getAttribute('title') ?? null,
        copyAria: copy?.getAttribute('aria-label') ?? null,
        copyDisabled: copy?.disabled ?? null,
        shaText: sha?.textContent ?? null,
        shaTitle: sha?.getAttribute('title') ?? null,
        rightAligned: branchRect !== null && headerRect !== null && headerRect.right - branchRect.right <= 8
      }
    })
    checks.push({
      name: `${scheme} commit history header shows the current branch and WIP short SHA`,
      ok:
        headerBranch.strong === `Commit history · ${basename(fixture)}` &&
        headerBranch.icon && headerBranch.iconHidden === 'true' && headerBranch.copyIcon &&
        headerBranch.name === 'main' && headerBranch.nameTitle === 'main' &&
        headerBranch.copyTitle === 'Copy branch name' && headerBranch.copyAria === 'Copy branch name' &&
        headerBranch.copyDisabled === false &&
        headerBranch.shaText === ' · WIP' && headerBranch.shaTitle === 'WIP' &&
        headerBranch.rightAligned,
      detail: headerBranch
    })
    // A long branch name ellipsizes inside the cluster and never pushes the copy button off the
    // header row or squeezes the title below a legible width (TC-005-2 / TC-006-2).
    const headerLongName = await page.evaluate(() => {
      const head = document.querySelector('.upper-region .region-head')
      const name = head?.querySelector('.region-branch-name')
      const copy = head?.querySelector('.region-branch button.icon-button')
      const strong = head?.querySelector('strong')
      if (!head || !name || !copy || !strong) return null
      const saved = name.textContent
      name.textContent = 'feature/' + 'very-long-branch-name-'.repeat(6)
      const headerRect = head.getBoundingClientRect()
      const nameRect = name.getBoundingClientRect()
      const copyRect = copy.getBoundingClientRect()
      const strongRect = strong.getBoundingClientRect()
      const state = {
        clipped: name.scrollWidth > name.clientWidth,
        ellipsis: getComputedStyle(name).textOverflow === 'ellipsis',
        noOverflow: copyRect.right <= headerRect.right + 1 && copyRect.width >= 20,
        titleKept: strongRect.width >= 100 && strongRect.right <= nameRect.left + 1,
        maxWidthShare: nameRect.width <= headerRect.width * 0.46
      }
      name.textContent = saved
      return state
    })
    checks.push({
      name: `${scheme} long header branch name ellipsizes without squeezing the title`,
      ok: headerLongName !== null && Object.values(headerLongName).every((value) => value === true),
      detail: headerLongName
    })
    await page.fill('input.search', 'RELEASE [')
    await page.waitForFunction(() => document.querySelectorAll('.table-row').length === 1)
    const hits = await page.locator('.message-cell').allTextContents()
    checks.push({
      name: `${scheme} literal search ignores case and accepts brackets`,
      ok: hits.length === 1 && hits[0] === 'Release [ready]',
      detail: hits
    })
    await page.fill('input.search', '')
    await page.waitForSelector('.table-row.wip')
    await page.locator('.message-cell', { hasText: 'Tagged release commit' }).waitFor({ timeout: 5000 })
    // Footer location strip (DP-20261201-01): the path row carries the focused workspace root and a
    // copy button; the remote toggle opens the address row. The copy button follows the text
    // instead of being pinned to the row's right edge — measured on the remote row, whose short
    // address leaves free width that a stretched text box would push the button across.
    const locationPath = page.locator('.location-path')
    const pathTitle = await locationPath.getAttribute('title')
    const toggleBeforeExpand = await page.evaluate(() => {
      const toggle = document.querySelector('.location-toggle').getBoundingClientRect()
      const copy = document.querySelector('.location-row .location-copy').getBoundingClientRect()
      const row = document.querySelector('.location-row').getBoundingClientRect()
      return { copyToToggle: toggle.left - copy.right, toggleToRowEnd: row.right - toggle.right }
    })
    await page.locator('.location-toggle').click()
    await page.waitForSelector('.remote-row', { timeout: 5000 })
    const remoteTitle = await page.locator('.location-remote').getAttribute('title')
    const remoteGap = await page.evaluate(() => {
      const tail = document.querySelector('.remote-row .location-tail').getBoundingClientRect()
      const copy = document.querySelector('.remote-row .location-copy').getBoundingClientRect()
      const row = document.querySelector('.remote-row').getBoundingClientRect()
      return { textToCopy: copy.left - tail.right, copyToRowEnd: row.right - copy.right }
    })
    await page.locator('.location-toggle').click()
    await page.waitForFunction(() => document.querySelectorAll('.remote-row').length === 0, undefined, { timeout: 5000 })
    checks.push({ name: `${scheme} footer shows the workspace path and remote`, ok: pathTitle === fixture && remoteTitle === 'git@example.com:acme/fixture.git', detail: { pathTitle, remoteTitle, fixture } })
    checks.push({
      name: `${scheme} footer copy button follows the text`,
      // Row gap is 4px; anything past 12px means the text box stretched and pushed the button away.
      ok: remoteGap.textToCopy <= 12 && remoteGap.copyToRowEnd > 20,
      detail: remoteGap
    })
    checks.push({
      name: `${scheme} footer expand toggle stays on the right edge`,
      ok: toggleBeforeExpand.toggleToRowEnd <= 4 && toggleBeforeExpand.copyToToggle > 20,
      detail: toggleBeforeExpand
    })
    // Upper-table flush (DP-20261201-02, TC-002): the column header row must sit flush under the
    // region head border and hug the upper scroll body's inner edges (0.5px tolerance), both at
    // rest and while the sticky head is scrolled. The scroll case shrinks the upper region
    // inline so the four fixture commits actually overflow, then restores the layout.
    const measureFlush = () =>
      page.evaluate(() => {
        const regionHead = document.querySelector('.upper-region .region-head')
        const tableHead = document.querySelector('.table-head')
        const body = document.querySelector('.upper-body')
        const bodyRect = body.getBoundingClientRect()
        const headRect = regionHead.getBoundingClientRect()
        const tableRect = tableHead.getBoundingClientRect()
        // Padding-box edges of the scroll body: 0 means the table hugs the region border's inner
        // edge. (A content-box comparison would be padding-invariant and could never flag the
        // 6px inset this DP removes, so the inner edge is the contract here.)
        const innerLeft = bodyRect.left + body.clientLeft
        const innerRight = innerLeft + body.clientWidth
        return {
          topGap: tableRect.top - headRect.bottom,
          leftGap: tableRect.left - innerLeft,
          rightGap: innerRight - tableRect.right,
          scrollTop: body.scrollTop,
          scrollLeft: body.scrollLeft
        }
      })
    const flushBefore = await measureFlush()
    const flushScrolled = await page.evaluate(() => {
      const region = document.querySelector('.upper-region')
      const body = document.querySelector('.upper-body')
      const savedFlex = region.style.flex
      region.style.flex = '0 0 140px'
      body.scrollTop = 40
      const regionHead = document.querySelector('.upper-region .region-head')
      const tableHead = document.querySelector('.table-head')
      const bodyRect = body.getBoundingClientRect()
      const headRect = regionHead.getBoundingClientRect()
      const tableRect = tableHead.getBoundingClientRect()
      const innerLeft = bodyRect.left + body.clientLeft
      const innerRight = innerLeft + body.clientWidth
      const state = {
        topGap: tableRect.top - headRect.bottom,
        leftGap: tableRect.left - innerLeft,
        rightGap: innerRight - tableRect.right,
        scrollTop: body.scrollTop
      }
      region.style.flex = savedFlex
      body.scrollTop = 0
      return state
    })
    const flushOk = (state) =>
      Math.abs(state.topGap) <= 0.5 && Math.abs(state.leftGap) <= 0.5 && Math.abs(state.rightGap) <= 0.5
    checks.push({
      name: `${scheme} upper table is flush with the region border`,
      ok: flushOk(flushBefore) && flushOk(flushScrolled),
      detail: { before: flushBefore, scrolled: flushScrolled }
    })
    const upperBox = await page.locator('.upper-body').boundingBox()
    await page.mouse.move(upperBox.x + upperBox.width / 2, upperBox.y + 20)
    await page.mouse.wheel(120, 0)
    await page.waitForTimeout(100)
    const overflowState = await page.evaluate(() => {
      const body = document.querySelector('.upper-body')
      return {
        overflowX: getComputedStyle(body).overflowX,
        heightBar: body.offsetHeight - body.clientHeight,
        scrollLeft: body.scrollLeft,
        scrollWidth: body.scrollWidth,
        clientWidth: body.clientWidth
      }
    })
    checks.push({
      name: `${scheme} 默认宽度没有横向溢出`,
      // At the preset widths the table itself must not overflow (scrollWidth === clientWidth): the
      // last column's resize handle now sits inside the table, so there is nothing to scroll
      // programmatically. The wheel above must not have moved the body either.
      ok:
        overflowState.overflowX === 'auto' &&
        overflowState.heightBar === 0 &&
        overflowState.scrollLeft === 0 &&
        overflowState.scrollWidth === overflowState.clientWidth,
      detail: overflowState
    })
    // Refs cell structure (20261201 refs-cell slim, TC-001): the cell carries badges only — the
    // worktree marker, the ahead/behind text and the nested wrapper are gone, and the three row
    // kinds carry exactly their expected children (WIP + branch, primary [+N], or nothing).
    const refsStructure = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.table-row')]
      const setOf = (row) =>
        [...(row.querySelector('.refs-cell')?.children ?? [])].map((el) =>
          el.classList.contains('refs-link') ? 'link' : el.classList.contains('badge-more') ? 'more' : el.classList.contains('badge-warning') ? 'wip' : el.classList.contains('badge-primary') ? 'primary' : 'other'
        )
      const kindOf = (row) => {
        const set = setOf(row)
        if (set.includes('wip')) return 'wip'
        return set.length === 0 ? 'empty' : 'refs'
      }
      const same = (set, expected) => JSON.stringify(set) === JSON.stringify(expected)
      const wipSets = rows.filter((row) => kindOf(row) === 'wip').map(setOf)
      const refsSets = rows.filter((row) => kindOf(row) === 'refs').map(setOf)
      const emptySets = rows.filter((row) => kindOf(row) === 'empty').map(setOf)
      return {
        rows: rows.length,
        refsCells: document.querySelectorAll('.table-row .refs-cell').length,
        nestedCells: document.querySelectorAll('.refs-cell .refs-cell').length,
        iconButtons: document.querySelectorAll('.refs-cell .icon-button').length,
        aheadBehind: document.querySelectorAll('.refs-cell .ahead-behind').length,
        wipSets,
        refsSets,
        emptySets,
        ok:
          rows.length === document.querySelectorAll('.table-row .refs-cell').length &&
          document.querySelectorAll('.refs-cell .refs-cell').length === 0 &&
          document.querySelectorAll('.refs-cell .icon-button').length === 0 &&
          document.querySelectorAll('.refs-cell .ahead-behind').length === 0 &&
          wipSets.length === 1 &&
          wipSets.every((set) => same(set, ['wip', 'primary', 'link'])) &&
          emptySets.length > 0 &&
          emptySets.every((set) => set.length === 0) &&
          refsSets.length > 0 &&
          refsSets.every((set) => same(set, ['primary', 'link']) || same(set, ['primary', 'more', 'link']))
      }
    })
    checks.push({ name: `${scheme} refs cell carries badges only`, ok: refsStructure.ok, detail: refsStructure })
    const headSha = (await git(fixture, 'rev-parse', 'HEAD')).trim()
    const connector = await page.evaluate((head) => {
      const styleOf = (el) => (el === null ? null : getComputedStyle(el))
      const rows = [...document.querySelectorAll('.table-row')].map((row) => {
        const cell = row.querySelector('.refs-cell')
        const cellRect = cell === null ? null : cell.getBoundingClientRect()
        const primary = row.querySelector('.refs-cell .badge-primary')
        const link = row.querySelector('.refs-cell > .refs-link')
        const bridge = row.querySelector('.graph-cell > span.refs-bridge')
        const circle = row.querySelector('.graph-cell svg circle')
        const linkStyle = styleOf(link)
        const primaryStyle = styleOf(primary)
        const bridgeStyle = styleOf(bridge)
        const circleStyle = styleOf(circle)
        const rectOf = (el) => (el === null ? null : el.getBoundingClientRect())
        const linkRect = rectOf(link)
        const bridgeRect = rectOf(bridge)
        const circleRect = rectOf(circle)
        return {
          sha: row.dataset.rowSha,
          isHead: row.dataset.rowSha === head,
          message: row.querySelector('.message-cell')?.textContent,
          rowHeight: row.getBoundingClientRect().height,
          strokes: [...row.querySelectorAll('.graph-cell svg path')].map(path => getComputedStyle(path).strokeWidth),
          hasWipBadge: row.querySelector('.refs-cell .badge-warning') !== null,
          hasMore: row.querySelector('.refs-cell .badge-more') !== null,
          hasPrimary: primary !== null,
          toneClass: [...row.classList].find((name) => name.startsWith('refs-tone-')) ?? null,
          linkCount: row.querySelectorAll('.refs-cell > .refs-link').length,
          iconCount: row.querySelectorAll('.refs-cell .badge-primary .refs-status-icon').length,
          linkIsLast: cell !== null && cell.lastElementChild !== null && cell.lastElementChild.classList.contains('refs-link'),
          link: linkStyle === null ? null : { color: linkStyle.backgroundColor, image: linkStyle.backgroundImage, height: linkStyle.height, top: linkRect === null ? null : linkRect.top, right: linkRect === null ? null : linkRect.right },
          primaryTone: primary === null ? [] : [...primary.classList].filter((name) => name.startsWith('badge-') && name !== 'badge-primary'),
          primary: primaryStyle === null ? null : { color: primaryStyle.borderTopColor, width: primaryStyle.borderTopWidth, style: primaryStyle.borderTopStyle },
          bridge: bridgeStyle === null ? null : {
            color: bridgeStyle.backgroundColor,
            height: bridgeStyle.height,
            image: bridgeStyle.backgroundImage,
            top: bridgeRect === null ? null : bridgeRect.top,
            left: bridgeRect === null ? null : bridgeRect.left,
            right: bridgeRect === null ? null : bridgeRect.right
          },
          circle: circleStyle === null ? null : {
            diameter: circleRect.width,
            ring: circleStyle.fill === 'none',
            stroke: parseFloat(circleStyle.strokeWidth),
            color: circleStyle.fill !== 'none' ? circleStyle.fill : circleStyle.stroke,
            left: circleRect === null ? null : circleRect.left
          },
          cellRight: cellRect === null ? null : cellRect.right,
          boxShadow: getComputedStyle(row).boxShadow,
          outline: getComputedStyle(row).outlineStyle
        }
      })
      return { rows, headRowCount: document.querySelectorAll('.table-row.head-row').length }
    }, headSha)
    await checkConnectorPixels(page, browser, scheme, checks, 1, outDir)
    const headRow = connector.rows.find((row) => row.isHead)
    const wipRow = connector.rows.find((row) => row.hasWipBadge)
    const currentRows = connector.rows.filter((row) => row.isHead || row.hasWipBadge)
    const otherRows = connector.rows.filter((row) => row.hasPrimary && !row.isHead && !row.hasWipBadge)
    const badgeRows = connector.rows.filter((row) => row.hasPrimary)
    const tagRows = connector.rows.filter((row) => row.primaryTone.includes('badge-success'))
    const remoteRows = connector.rows.filter((row) => row.primaryTone.includes('badge-neutral'))
    checks.push({
      name: `${scheme} refs connector follows every primary badge`,
      ok:
        badgeRows.length > 0 &&
        connector.rows.every((row) =>
          row.hasPrimary ? row.linkCount === 1 && row.linkIsLast : row.linkCount === 0
        ) &&
        connector.rows.every((row) => row.toneClass === null) &&
        connector.rows.some((row) => row.hasMore) &&
        connector.rows.filter((row) => row.hasMore).every((row) => row.linkIsLast),
      detail: {
        rows: connector.rows.map((row) => ({ sha: row.sha, hasPrimary: row.hasPrimary, hasMore: row.hasMore, linkCount: row.linkCount, linkIsLast: row.linkIsLast, toneClass: row.toneClass }))
      }
    })
    checks.push({
      name: `${scheme} refs connector takes its row's lane color`,
      ok:
        badgeRows.length > 0 &&
        badgeRows.every(({ link, primary, circle }) =>
          link && primary && circle && primary.color === circle.color &&
          (link.image === 'none' ? link.color === circle.color : link.image.includes(circle.color))) &&
        otherRows.length > 0 &&
        otherRows.every((row) => row.link !== null && row.link.height === '1px' && row.primary !== null && row.primary.width === '1px') &&
        tagRows.length > 0 &&
        tagRows.every((row) => row.link !== null && row.circle !== null && row.link.color === row.circle.color) &&
        remoteRows.length > 0 &&
        remoteRows.every((row) => row.link !== null && row.circle !== null && row.link.color === row.circle.color),
      detail: {
        others: otherRows.map((row) => ({ sha: row.sha, tone: row.primaryTone, link: row.link, primary: row.primary })),
        tags: tagRows.map((row) => ({ sha: row.sha, link: row.link, primary: row.primary })),
        remotes: remoteRows.map((row) => ({ sha: row.sha, link: row.link, primary: row.primary })),
        wip: badgeRows.filter((row) => row.hasWipBadge).map((row) => ({ sha: row.sha, link: row.link, primary: row.primary }))
      }
    })
    checks.push({
      name: `${scheme} WIP row draws a dashed lane badge and connector`,
      ok:
        wipRow !== undefined &&
        wipRow.primary !== null &&
        wipRow.primary.style === 'dashed' &&
        wipRow.primary.width === '1px' &&
        wipRow.link !== null &&
        wipRow.link.height === '1px' &&
        wipRow.link.image.includes('repeating-linear-gradient') &&
        wipRow.bridge !== null &&
        wipRow.bridge.image === wipRow.link.image &&
        wipRow.bridge.image.includes(wipRow.primary.color) &&
        wipRow.outline === 'none',
      detail: { wip: wipRow }
    })
    checks.push({
      name: `${scheme} checked-out HEAD row draws the 1px lane-color connector`,
      ok:
        headRow !== undefined &&
        headRow.primary !== null &&
        headRow.primary.width === '1px' &&
        headRow.link !== null &&
        headRow.link.height === '1px' &&
        headRow.bridge !== null &&
        headRow.bridge.height === '1px' &&
        headRow.link.color === headRow.primary.color &&
        headRow.link.color === headRow.bridge.color &&
        headRow.circle !== null &&
        headRow.link.color === headRow.circle.color,
      detail: { head: headRow, wip: wipRow, current: currentRows.map((row) => row.sha) }
    })
    checks.push({
      name: `${scheme} 1px connectors share a centerline`,
      ok:
        badgeRows.length > 0 &&
        badgeRows.every(
          (row) =>
            row.link !== null &&
            row.link.top !== null &&
            row.bridge !== null &&
            row.bridge.top !== null &&
            row.bridge.image === row.link.image && row.bridge.color === row.link.color &&
            row.bridge.height === '1px' && row.link.height === '1px' &&
            Math.abs(row.link.top - row.bridge.top) < 0.01
        ),
      detail: {
        rows: badgeRows.map((row) => ({
          sha: row.sha,
          linkTop: row.link?.top ?? null,
          bridgeTop: row.bridge?.top ?? null,
          linkHeight: row.link?.height ?? null,
          bridgeHeight: row.bridge?.height ?? null
        }))
      }
    })
    checks.push({
      name: `${scheme} checked-out rows keep status icons beside the connector`,
      ok:
        headRow !== undefined &&
        wipRow !== undefined &&
        headRow.iconCount === 3 &&
        headRow.linkCount === 1 &&
        headRow.primary !== null &&
        headRow.primary.width === '1px' &&
        headRow.link !== null &&
        headRow.link.color === headRow.primary.color &&
        wipRow.iconCount === 3 &&
        wipRow.linkCount === 1 &&
        wipRow.primary !== null &&
        wipRow.primary.style === 'dashed' &&
        wipRow.link !== null &&
        wipRow.link.image.includes('repeating-linear-gradient'),
      detail: {
        head: { sha: headRow?.sha ?? null, iconCount: headRow?.iconCount ?? null, linkCount: headRow?.linkCount ?? null, primary: headRow?.primary ?? null },
        wip: { sha: wipRow?.sha ?? null, iconCount: wipRow?.iconCount ?? null, linkCount: wipRow?.linkCount ?? null, primary: wipRow?.primary ?? null }
      }
    })
    checks.push({
      name: `${scheme} connector segments meet at the refs cell edge`,      ok:
        headRow !== undefined &&
        headRow.link !== null &&
        headRow.bridge !== null &&
        headRow.circle !== null &&
        Math.abs(headRow.bridge.left - headRow.cellRight) <= 1 &&
        Math.abs(headRow.link.right - headRow.cellRight - 6) <= 1 &&
        Math.abs(headRow.bridge.right - headRow.circle.left) <= 1,
      detail: {
        bridgeLeft: headRow?.bridge?.left ?? null,
        linkRight: headRow?.link?.right ?? null,
        cellRight: headRow?.cellRight ?? null,
        circleLeft: headRow?.circle?.left ?? null,
        bridgeRight: headRow?.bridge?.right ?? null
      }
    })
    checks.push({
      name: `${scheme} head inset line is gone`,
      ok: connector.headRowCount === 0 && headRow !== undefined && headRow.boxShadow === 'none',
      detail: { headRowCount: connector.headRowCount, boxShadow: headRow?.boxShadow ?? null }
    })
    const strokes = connector.rows.flatMap(row => row.strokes)
    checks.push({
      name: `${scheme} lane paths use 1px strokes`,
      ok: strokes.length > 0 && strokes.every(width => width === '1px'),
      detail: strokes
    })
    checks.push({
      name: `${scheme} all branches retain native node sizes and 24px rows`,
      ok: connector.rows.length === initial.rows.length && connector.rows.every(row =>
        Math.abs(row.rowHeight - 24) <= 0.5 &&
        row.circle?.diameter === (row.isHead ? 13 : row.message === 'Merge feature branch' ? 9 : 7) &&
        row.circle.ring === row.hasWipBadge && (!row.hasWipBadge || row.circle.stroke === 1.5)),
      detail: connector.rows.map((row) => ({ sha: row.sha, height: row.rowHeight }))
    })
    // Badge width comes from the column (TC-002): the cell reserves its 4px right padding, the
    // short branch badge shows its full text (no pre-truncating ellipsis, tooltip equals the
    // text) and the over-long branch label only ellipsizes through CSS inside the column. The
    // ellipsis now lives on .badge-label (the icons take their fixed share first).
    const refsMetrics = await page.evaluate(() => {
      const cell = document.querySelector('.table-row .refs-cell')
      const badges = [...document.querySelectorAll('.refs-cell .badge-primary')]
      const long = badges.find((badge) => badge.title === 'feature/very-long-branch-name-for-refs-cell') ?? null
      const short = badges.find((badge) => badge.title === 'main') ?? null
      const metricsOf = (badge) => {
        const label = badge === null ? null : badge.querySelector('.badge-label')
        return label === null ? null : { text: label.textContent, clientWidth: label.clientWidth, scrollWidth: label.scrollWidth }
      }
      return {
        paddingRight: getComputedStyle(cell).paddingRight,
        primaryCount: badges.length,
        preTruncated: badges.filter((badge) => badge.textContent.includes('…')).map((badge) => badge.title),
        tooltipMismatch: badges.filter((badge) => badge.title !== badge.textContent).map((badge) => badge.title),
        long: metricsOf(long),
        short: metricsOf(short)
      }
    })
    checks.push({
      name: `${scheme} refs badge width comes from the column`,
      ok:
        refsMetrics.paddingRight === '4px' &&
        refsMetrics.primaryCount > 0 &&
        refsMetrics.preTruncated.length === 0 &&
        refsMetrics.tooltipMismatch.length === 0 &&
        refsMetrics.short !== null &&
        refsMetrics.short.scrollWidth === refsMetrics.short.clientWidth &&
        refsMetrics.long !== null &&
        refsMetrics.long.scrollWidth > refsMetrics.long.clientWidth,
      detail: refsMetrics
    })
    // Refs left inset (DP-20261201-08, TC-002): the refs cell reserves 4px on its left, so the first
    // badge starts 4px inside the upper body's content edge; the refs header name button carries the
    // same 4px inset, keeping the column name aligned with the badges below it.
    const refsInset = await page.evaluate(() => {
      const body = document.querySelector('.upper-body')
      const bodyRect = body.getBoundingClientRect()
      const contentLeft = bodyRect.left + body.clientLeft + parseFloat(getComputedStyle(body).paddingLeft)
      const row = [...document.querySelectorAll('.table-row')].find((candidate) => {
        const first = candidate.querySelector('.refs-cell')?.firstElementChild ?? null
        return first !== null && first.classList.contains('badge')
      })
      const cell = row?.querySelector('.refs-cell') ?? null
      const badge = cell?.firstElementChild ?? null
      const headName = document.querySelector('.col-head-refs .col-name')
      const headPadding = headName === null ? null : parseFloat(getComputedStyle(headName).paddingLeft)
      return {
        paddingLeft: cell === null ? null : getComputedStyle(cell).paddingLeft,
        badgeInset: badge === null ? null : badge.getBoundingClientRect().left - contentLeft,
        headGap:
          headName === null || badge === null
            ? null
            : headName.getBoundingClientRect().left + headPadding - badge.getBoundingClientRect().left
      }
    })
    checks.push({
      name: `${scheme} refs cell left inset`,
      ok: refsInset.paddingLeft === '4px' && refsInset.badgeInset !== null && Math.abs(refsInset.badgeInset - 4) <= 1,
      detail: refsInset
    })
    checks.push({
      name: `${scheme} refs header aligns with its content`,
      ok: refsInset.headGap !== null && Math.abs(refsInset.headGap) <= 1,
      detail: refsInset
    })
    // Branch badge status icons (DP-20261201-05, TC-007-1/2): cloud → check → folder inside the
    // main badge and the WIP row's badge, each a currentColor stroke SVG with no text node; the
    // slash-named long branch is a local branch (accent) without any status icon.
    const worktreeTitle = 'Worktree'
    const refsIcons = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.table-row')]
      const badgesOf = (row) => [...row.querySelectorAll('.refs-cell .badge-primary')]
      const findBadge = (title) => rows.flatMap(badgesOf).find((badge) => badge.title === title) ?? null
      const iconsOf = (badge) =>
        badge === null
          ? []
          : [...badge.querySelectorAll('.refs-status-icon')].map((icon) => {
              const svg = icon.querySelector('svg')
              return {
                title: icon.title,
                svgs: icon.querySelectorAll('svg').length,
                ariaHidden: svg === null ? null : svg.getAttribute('aria-hidden'),
                stroke: svg === null ? null : svg.getAttribute('stroke'),
                fill: svg === null ? null : svg.getAttribute('fill'),
                text: icon.textContent,
                computedStroke: svg === null ? null : getComputedStyle(svg).stroke,
                badgeColor: getComputedStyle(icon.closest('.badge-primary')).color
              }
            })
      const wipRow = rows.find((row) => row.querySelector('.refs-cell .badge-warning')) ?? null
      const wipBadge = wipRow === null ? null : badgesOf(wipRow).find((badge) => badge.title === 'main') ?? null
      const longBadge = findBadge('feature/very-long-branch-name-for-refs-cell')
      return {
        main: iconsOf(findBadge('main')),
        wip: iconsOf(wipBadge),
        wipRows: wipRow === null ? 0 : 1,
        long: iconsOf(longBadge),
        longClass: longBadge === null ? '' : longBadge.className
      }
    })
    const iconShapeOk = (icons) =>
      icons.length === 3 &&
      icons.every(
        (icon) =>
          icon.svgs === 1 &&
          icon.ariaHidden === 'true' &&
          icon.text === '' &&
          icon.stroke === 'currentColor' &&
          icon.fill === 'none' &&
          (icon.computedStroke === icon.badgeColor || icon.computedStroke === 'currentColor')
      )
    const iconOrder = ['Pushed to remote', 'Current branch', worktreeTitle]
    checks.push({
      name: `${scheme} refs badge carries the pushed/head/worktree icons in order`,
      ok:
        iconShapeOk(refsIcons.main) &&
        iconShapeOk(refsIcons.wip) &&
        refsIcons.wipRows === 1 &&
        JSON.stringify(refsIcons.main.map((icon) => icon.title)) === JSON.stringify(iconOrder) &&
        JSON.stringify(refsIcons.wip.map((icon) => icon.title)) === JSON.stringify(iconOrder),
      detail: refsIcons
    })
    checks.push({
      name: `${scheme} slash long branch badge carries no status icons`,
      ok: refsIcons.long.length === 0 && refsIcons.longClass.includes('badge-accent'),
      detail: { icons: refsIcons.long, className: refsIcons.longClass }
    })
    // Narrow refs column (TC-002-3): at the 48px floor the badges shrink inside the cell instead
    // of widening the row — no row or scroll body gains horizontal overflow. The preset widths
    // are restored right after.
    const refsHandle = await page.locator('.col-resize').first().boundingBox()
    await page.mouse.move(refsHandle.x + refsHandle.width / 2, refsHandle.y + refsHandle.height / 2)
    await page.mouse.down()
    await page.mouse.move(refsHandle.x + refsHandle.width / 2 - 200, refsHandle.y + refsHandle.height / 2, { steps: 4 })
    await page.mouse.up()
    await page.waitForTimeout(100)
    const refsNarrow = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.table-row')]
      const cells = rows.map((row) => row.querySelector('.refs-cell'))
      const labels = rows.flatMap((row) => [...row.querySelectorAll('.refs-cell .badge-primary .badge-label')])
      const body = document.querySelector('.upper-body')
      return {
        refsTrack: document.querySelector('.table-head').style.gridTemplateColumns.split(' ')[0],
        cells: cells.length,
        hiddenCells: cells.filter((cell) => getComputedStyle(cell).overflow === 'hidden').length,
        rowsOverflowing: rows.filter((row) => row.scrollWidth > row.clientWidth + 1).length,
        bodyOverflowing: body.scrollWidth > body.clientWidth + 1,
        shrunkBadges: labels.filter((label) => label.scrollWidth > label.clientWidth).length
      }
    })
    checks.push({
      name: `${scheme} narrow refs column clips inside its cell`,
      ok:
        refsNarrow.refsTrack === '48px' &&
        refsNarrow.cells > 0 &&
        refsNarrow.hiddenCells === refsNarrow.cells &&
        refsNarrow.rowsOverflowing === 0 &&
        refsNarrow.bodyOverflowing === false &&
        refsNarrow.shrunkBadges > 0,
      detail: refsNarrow
    })
    const restoreColumn = async index => {
      await page.locator('.col-head').nth(index).locator('.col-name').dblclick()
      await page.waitForFunction(key => window.__storage.get('layout.colWidths')?.[key] === undefined,
        ['refs', 'graph', 'message', 'author', 'datetime'][index], { timeout: 5000 })
    }
    await restoreColumn(0)
    // Row context menu and toolbar fetch (DP-20261201-11, TC-011): a real commit row opens the
    // grouped menu at the pointer, the WIP row suppresses it, Escape closes the menu, the
    // create-branch item opens the focused name dialog, and the toolbar carries the fetch button.
    const rowBoxOf = (which) =>
      page.evaluate((kind) => {
        const rows = [...document.querySelectorAll('.table-row')]
        const match =
          kind === 'wip'
            ? rows.find((row) => row.querySelector('.refs-cell .badge-warning') !== null)
            : rows.find(
                (row) =>
                  row.dataset.rowSha !== undefined &&
                  row.dataset.rowSha !== 'WIP' &&
                  row.querySelector('.refs-cell .badge-warning') === null
              )
        if (!match) {
          return null
        }
        const rect = match.getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      }, which)
    const rightClickRow = async (which) => {
      const point = await rowBoxOf(which)
      if (point === null) {
        return false
      }
      await page.mouse.click(point.x, point.y, { button: 'right' })
      return true
    }
    const fetchState = await page.evaluate(() => {
      const button = document.querySelector('.fetch-button')
      return button === null ? null : { disabled: button.disabled, title: button.getAttribute('title') }
    })
    checks.push({
      name: `${scheme} toolbar shows an enabled fetch button`,
      ok: fetchState !== null && fetchState.disabled === false && fetchState.title === null,
      detail: fetchState
    })
    await rightClickRow('commit')
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    const rowMenuState = await page.evaluate(() => ({
      items: [...document.querySelectorAll('.row-menu .popup-menu-item')].map((item) => item.textContent ?? ''),
      separators: document.querySelectorAll('.row-menu .popup-menu-separator').length,
      role: document.querySelector('.row-menu')?.getAttribute('role') ?? null
    }))
    const rowMenuOk =
      rowMenuState.role === 'menu' &&
      rowMenuState.separators === 2 &&
      ['Fetch', 'Pull', 'Create branch…', 'Copy SHA', 'Copy Git URL', 'Copy workspace path'].every((label) =>
        rowMenuState.items.includes(label)
      )
    checks.push({ name: `${scheme} commit row opens the grouped row menu`, ok: rowMenuOk, detail: rowMenuState })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(100)
    const rowMenuClosed = (await page.locator('.row-menu').count()) === 0
    checks.push({ name: `${scheme} row menu closes on Escape`, ok: rowMenuClosed, detail: rowMenuClosed })
    // Remote-primary row menu (DP-20261221-02 TC-002 / TC-003): a commit whose primary badge is
    // a remote-tracking ref offers Copy branch name and copies the full remote ref.
    const remoteRow = page.locator('.table-row', {
      has: page.locator('.message-cell', { hasText: 'Remote tracking commit' })
    })
    await remoteRow.click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    const remoteMenuItems = await page.locator('.row-menu .popup-menu-item').allTextContents()
    await page.click('.row-menu .popup-menu-item:has-text("Copy branch name")')
    await page.waitForFunction(
      () => [...document.querySelectorAll('.notice.accent')].some((notice) => notice.textContent.includes('Copied')),
      undefined,
      { timeout: 5000 }
    )
    const remoteCopyState = await page.evaluate(() => ({
      notice: document.querySelector('.notice.accent')?.textContent ?? '',
      texts: window.__copyProbe.texts
    }))
    checks.push({
      name: `${scheme} remote primary badge row copies the full remote ref`,
      ok:
        remoteMenuItems.includes('Copy branch name') &&
        remoteCopyState.texts.at(-1) === 'origin/old' &&
        remoteCopyState.notice.includes('Copied'),
      detail: { remoteMenuItems, ...remoteCopyState }
    })
    await page.click('.notice.accent .notice-dismiss')
    await page.waitForFunction(() => document.querySelectorAll('.notice.accent').length === 0, undefined, { timeout: 5000 })
    await page.locator('.upper-body').evaluate((el) => {
      el.scrollTop = 0
    })
    const wipClicked = await rightClickRow('wip')
    await page.waitForTimeout(150)
    const wipMenuCount = await page.locator('.row-menu').count()
    checks.push({
      name: `${scheme} WIP row suppresses the row menu`,
      ok: wipClicked && wipMenuCount === 0,
      detail: { wipClicked, wipMenuCount }
    })
    await page.mouse.click(5, 5)
    await rightClickRow('commit')
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    await page.click('.row-menu .popup-menu-item:has-text("Create branch…")')
    await page.waitForSelector('.dialog', { timeout: 5000 })
    await page.waitForFunction(
      () => document.activeElement !== null && document.activeElement.matches('.dialog input'),
      undefined,
      { timeout: 5000 }
    )
    const dialogState = await page.evaluate(() => ({
      focused: document.activeElement !== null && document.activeElement.matches('.dialog input'),
      mode: document.querySelector('.dialog')?.dataset.mode ?? null,
      title: document.querySelector('.dialog strong')?.textContent ?? ''
    }))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelectorAll('.dialog').length === 0, undefined, { timeout: 5000 })
    checks.push({
      name: `${scheme} create-branch item opens a focused name dialog`,
      ok: dialogState.focused && dialogState.mode === 'create' && dialogState.title.includes('Create branch at'),
      detail: dialogState
    })
    // Switch-branch item (DP-20261201-11 TC-012): the same dialog opens in switch mode with the
    // caret in the input, and the two local name rules keep it open on their error line instead of
    // reaching the host (a host write fails in this fixture, so only the local rules are asserted).
    await rightClickRow('commit')
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    await page.click('.row-menu .popup-menu-item:has-text("Switch branch…")')
    await page.waitForSelector('.dialog', { timeout: 5000 })
    await page.waitForFunction(
      () => document.activeElement !== null && document.activeElement.matches('.dialog input'),
      undefined,
      { timeout: 5000 }
    )
    const switchDialogState = await page.evaluate(() => ({
      focused: document.activeElement !== null && document.activeElement.matches('.dialog input'),
      mode: document.querySelector('.dialog')?.dataset.mode ?? null,
      title: document.querySelector('.dialog strong')?.textContent ?? ''
    }))
    checks.push({
      name: `${scheme} switch-branch item opens a focused name dialog`,
      ok: switchDialogState.focused && switchDialogState.mode === 'switch' && switchDialogState.title === 'Switch branch',
      detail: switchDialogState
    })
    const confirmButton = '.dialog .dialog-actions button:nth-child(2)'
    await page.fill('.dialog input', '-bad')
    await page.click(confirmButton)
    const leadingDashState = await page.evaluate(() => ({
      error: document.querySelector('.dialog-error')?.textContent ?? '',
      dialogs: document.querySelectorAll('.dialog').length
    }))
    checks.push({
      name: `${scheme} leading-dash name keeps the dialog open with the rule error`,
      ok: leadingDashState.dialogs === 1 && leadingDashState.error.includes('cannot start with "-"'),
      detail: leadingDashState
    })
    await page.fill('.dialog input', '')
    await page.click(confirmButton)
    const requiredState = await page.evaluate(() => ({
      error: document.querySelector('.dialog-error')?.textContent ?? '',
      dialogs: document.querySelectorAll('.dialog').length
    }))
    checks.push({
      name: `${scheme} empty name keeps the dialog open with the required hint`,
      ok: requiredState.dialogs === 1 && requiredState.error === 'Enter a branch name.',
      detail: requiredState
    })
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelectorAll('.dialog').length === 0, undefined, { timeout: 5000 })
    // Keyboard resize evidence (TC-010-2): the first header handle widens its column by one step
    const templateBefore = await page.evaluate(() => document.querySelector('.table-head').style.gridTemplateColumns)
    await page.focus('.col-resize')
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(100)
    const templateAfter = await page.evaluate(() => document.querySelector('.table-head').style.gridTemplateColumns)
    // Pointer drag evidence (TC-010-1): drag the datetime handle (5th of the 6 default handles —
    // the changes column starts hidden) 20px to the right
    const handle = await page.locator('.col-resize').nth(4).boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(handle.x + handle.width / 2 + 20, handle.y + handle.height / 2, { steps: 4 })
    await page.mouse.up()
    await page.waitForTimeout(100)
    const templateDragged = await page.evaluate(() => document.querySelector('.table-head').style.gridTemplateColumns)
    await restoreColumn(0)
    await restoreColumn(4)
    const templateReset = await page.evaluate(() => document.querySelector('.table-head').style.gridTemplateColumns)
    checks.push({
      name: `${scheme} column resize and per-header reset`,
      ok: templateAfter !== templateBefore && templateDragged !== templateAfter && templateReset === templateBefore,
      detail: { templateBefore, templateAfter, templateDragged, templateReset }
    })
    await page.locator('.table-row.wip .message-cell').click()
    await page.waitForSelector('.table-row.wip.selected')
    await page.waitForSelector('.change-group .file-row')
    const graphHandle = page.locator('.col-resize').nth(1)
    const graphMetrics = () => page.evaluate(() => {
      const body = document.querySelector('.upper-body')
      const handle = document.querySelectorAll('.col-resize')[1]
      const cells = [...document.querySelectorAll('.table-row .graph-cell')]
      const first = cells[0].getBoundingClientRect()
      const svg = cells[0].querySelector('svg')
      const dot = svg.querySelector('circle').getBoundingClientRect()
      return {
        width: first.width,
        content: svg.width.baseVal.value,
        min: Number(handle.getAttribute('aria-valuemin')),
        max: Number(handle.getAttribute('aria-valuemax')),
        now: Number(handle.getAttribute('aria-valuenow')),
        saved: window.__storage.get('layout.colWidths') ?? {},
        refs: document.querySelector('.refs-cell').clientWidth,
        message: document.querySelector('.message-cell').clientWidth,
        top: body.scrollTop,
        left: body.scrollLeft,
        overflow: body.scrollWidth - body.clientWidth,
        lane: dot.left + dot.width / 2 - first.left,
        aligned: cells.every(cell => cell.querySelector('svg').getBoundingClientRect().left === cell.getBoundingClientRect().left),
        bars: document.querySelectorAll('.commit-table [role="scrollbar"], .commit-table [role="slider"], .graph-scrollbar').length
      }
    })
    const checkGraph = (name, ok, detail) => checks.push({ name: `${scheme} ${name}`, ok, detail })
    const graphFixed = state => state.lane === 11 && state.aligned && !state.bars && !state.left && !state.overflow
    const dragGraph = async (delta, cancel = false) => {
      const box = await graphHandle.boundingBox()
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + delta, y, { steps: 4 })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const preview = await graphMetrics()
      if (cancel) await graphHandle.dispatchEvent('pointercancel', { pointerId: 1 })
      await page.mouse.up()
      const settled = await graphMetrics()
      return { preview, settled }
    }
    const graphStart = await graphMetrics()
    const graphMax = graphStart.content
    checkGraph('wide history keeps default width and publishes the loaded bound',
      graphFixed(graphStart) && graphStart.width === 132 && graphStart.min === 44 && graphStart.now === 132 &&
      graphMax > 132 && graphMax % 11 === 0 && graphStart.max === graphMax, graphStart)
    await page.screenshot({ path: join(outDir, `all-branches-${scheme}.png`) })
    await graphHandle.click()
    const cancelled = await dragGraph(-33, true)
    checkGraph('press and cancelled resize leave the stored width intact',
      cancelled.preview.width === 99 && cancelled.preview.saved.graph === undefined &&
      cancelled.settled.width === 132 && cancelled.settled.saved.graph === undefined, cancelled)
    const minimum = await dragGraph(-200)
    checkGraph('drag preview and release clamp to 44px', graphFixed(minimum.settled) &&
      minimum.preview.width === 44 && minimum.preview.saved.graph === undefined &&
      minimum.settled.width === 44 && minimum.settled.saved.graph === 44 && minimum.settled.now === 44, minimum)
    const graphProbe = () => page.evaluate(() => {
      const rows = [...document.querySelectorAll('.table-row')]
      return rows.map(row => {
        const cell = row.querySelector('.graph-cell')
        const bounds = cell.getBoundingClientRect()
        const dot = cell.querySelector('circle').getBoundingClientRect()
        const bridge = cell.querySelector('.refs-bridge')?.getBoundingClientRect()
        const tagged = row.querySelector('.badge-primary') !== null
        const center = dot.left + dot.width / 2
        const hit = document.elementsFromPoint(center, dot.top + dot.height / 2).some(node => cell.contains(node))
        return {
          sha: row.dataset.rowSha,
          clipped: dot.left >= bounds.right,
          hit,
          tagged,
          connected: tagged
            ? !!bridge && Math.abs(bridge.left - row.querySelector('.refs-cell').getBoundingClientRect().right) < 1 &&
              Math.abs(Math.min(bridge.right, bounds.right) - Math.min(dot.left, bounds.right)) < 1
            : !bridge
        }
      })
    })
    const clipped = await graphProbe()
    const outside = clipped.filter(row => row.clipped && row.tagged)
    checkGraph('right edge clips branches while badges keep the connector across the gap',
      outside.length > 0 && outside.every(row => !row.hit) &&
      clipped.some(row => !row.tagged) && clipped.every(row => row.connected), clipped)
    await page.screenshot({ path: join(outDir, `narrow-graph-${scheme}.png`) })
    await page.evaluate(() => {
      document.querySelector('.upper-region').style.flex = '0 0 180px'
      document.querySelector('.upper-body').scrollTop = 0
    })
    await page.locator('.table-row.wip .graph-cell').hover()
    const wheelStates = []
    for (const [dx, dy] of [[0, 150], [0, 130], [200, 0], [0, -500]]) {
      await page.mouse.wheel(dx, dy)
      await page.waitForTimeout(300)
      wheelStates.push(await graphMetrics())
    }
    const [down, deeper, sideways, up] = wheelStates
    checkGraph('wheel on graph scrolls only the history, preserving all lane origins',
      down.top > 0 && deeper.top > down.top && sideways.top === deeper.top && up.top === 0 &&
      wheelStates.every(state => graphFixed(state) && state.width === 44), wheelStates)
    await page.evaluate(() => { document.querySelector('.upper-region').style.flex = '' })
    const maximum = await dragGraph(380)
    const expanded = await graphProbe()
    checkGraph('widening to the loaded topology reveals previously clipped nodes',
      maximum.preview.width === graphMax && maximum.settled.width === graphMax &&
      maximum.settled.saved.graph === graphMax && maximum.settled.now === graphMax &&
      graphFixed(maximum.settled) && outside.every(node => expanded.some(row => row.sha === node.sha && !row.clipped && row.hit)),
      { maximum, expanded })
    await page.setViewportSize({ width: 360, height: 900 })
    await page.waitForSelector('.table-row .sha-cell', { state: 'visible', timeout: 5000 })
    const compressed = await graphMetrics()
    await page.setViewportSize({ width: 900, height: 1355 })
    await page.waitForSelector('.table-row .sha-cell', { timeout: 5000 })
    const recovered = await graphMetrics()
    checkGraph('窄屏保留手动图宽并允许横向滚动',
      compressed.aligned && compressed.overflow > 0 && compressed.message >= 72 && compressed.width === graphMax &&
      compressed.saved.graph === graphMax && graphFixed(recovered) && recovered.width === graphMax,
      { compressed, recovered })
    const keyboard = []
    for (const key of ['ArrowRight', 'Home', 'ArrowLeft', 'ArrowRight', 'Enter', 'End']) {
      await graphHandle.press(key)
      keyboard.push(await graphMetrics())
    }
    checkGraph('graph separator adjusts by 11px and respects Home, End and unrelated keys',
      [graphMax, 132, 121, 132, 132, graphMax].every((value, index) =>
        keyboard[index].width === value && keyboard[index].now === value && graphFixed(keyboard[index])) &&
      keyboard[1].saved.graph === undefined && keyboard[5].saved.graph === graphMax, keyboard)
    await page.locator('.col-resize').first().press('ArrowRight')
    const beforeReset = await graphMetrics()
    await graphHandle.dblclick()
    const afterReset = await graphMetrics()
    checkGraph('double-click graph separator resets only graph width',
      beforeReset.saved.refs > graphStart.refs && afterReset.saved.refs === beforeReset.saved.refs &&
      afterReset.refs === beforeReset.refs && afterReset.width === 132 && afterReset.saved.graph === undefined,
      { beforeReset, afterReset })
    await restoreColumn(0)
    await graphHandle.press('ArrowLeft')
    await restoreColumn(1)
    const restoredGraph = await graphMetrics()
    checkGraph('graph header resets width without changing lane spacing',
      restoredGraph.width === 132 && restoredGraph.content === graphMax && graphFixed(restoredGraph), restoredGraph)
    // Change region (DP-20261130-04): the selected row's file list renders and is the only lower
    // content; file diffs open in the editor, so the artifact holds no diff pane at all.
    await page.waitForSelector('.file-row', { timeout: 15000 })
    // WIP change groups (DP-20261208-01): two headed groups over the file rows, row actions on
    // the changes group, a working stage/unstage round trip through the real worker over the
    // fixture repository, and the file context menu with its discard confirmation.
    const groupText = () =>
      page.evaluate(() => [...document.querySelectorAll('.change-group')].map((group) => ({
        title: group.querySelector('.group-head strong')?.textContent ?? '',
        count: group.querySelector('.group-count')?.textContent ?? '',
        bulk: group.querySelector('.group-action')?.getAttribute('aria-label') ?? '',
        actions: group.querySelectorAll('.row-action').length
      })))
    const checkSummary = async (name, panel = page) => {
      const result = await panel.locator('.lower-region .region-head').evaluate(header => {
        const probe = document.createElement('span')
        header.append(probe)
        const tones = { A: '--added', M: '--modified', D: '--removed', '+': '--added', '-': '--removed' }
        const counts = [...header.querySelectorAll('.file-counts > span, .line-stats > span')].map(el => {
          const label = el.textContent.trim()
          const token = Number(label.slice(1)) === 0 ? '--orca-muted-foreground' : tones[label[0]]
          probe.style.color = `var(${token})`
          const expected = getComputedStyle(probe).color
          const actual = getComputedStyle(el).color
          return { label, actual, expected, matches: actual === expected }
        })
        probe.remove()
        const group = header.querySelector('.file-counts')
        return { counts, intact: !!group && group.title === group.textContent }
      })
      checks.push({
        name: `${scheme} ${name} summary colors`,
        ok: result.intact && result.counts.length === 5 && result.counts.every(item => item.matches),
        detail: result
      })
    }
    await checkSummary('worktree')
    const fileStats = await page.locator('.change-group .file-row', { hasText: 'a.txt' }).first().evaluate(row => ({
      added: row.querySelector('.added')?.textContent,
      removed: row.querySelector('.removed')?.textContent
    }))
    checks.push({ name: `${scheme} worktree line counts`, ok: fileStats.added === '+1' && fileStats.removed === '-1', detail: fileStats })
    await page.screenshot({ path: join(outDir, `git-graph-worktree-${scheme}.png`) })
    const listFonts = await page.evaluate(() => {
      const selectors = ['.message-cell', '.sha-cell', '.file-path']
      return selectors.map(selector => getComputedStyle(document.querySelector(selector)).fontSize)
    })
    checks.push({
      name: `${scheme} commit message, SHA and changed file share the 12px list size`,
      ok: listFonts.every(size => size === '12px'),
      detail: listFonts
    })
    const groupsBefore = await groupText()
    checks.push({
      name: `${scheme} WIP change groups render with counts and row actions`,
      ok:
        groupsBefore.length === 2 &&
        groupsBefore[0].title === 'Staged changes' &&
        groupsBefore[0].count === '0' &&
        groupsBefore[0].bulk === '' &&
        groupsBefore[0].actions === 0 &&
        groupsBefore[1].title === 'Changes' &&
        groupsBefore[1].count === '3' &&
        groupsBefore[1].bulk === 'Stage all changes' &&
        groupsBefore[1].actions >= 3,
      detail: groupsBefore
    })
    // Row action order (DP-20261211-01): the changes group mirrors the host source-control panel
    // (discard first, stage second); directory rows carry the stage action only.
    const rowActionLabels = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.change-group')].map((group) => ({
          files: [...group.querySelectorAll('.file-row')].map((row) => ({
            text: (row.innerText ?? '').replace(/\s+/g, ' ').trim(),
            labels: [...row.querySelectorAll('.row-action')].map((button) => button.getAttribute('aria-label'))
          })),
          dirs: [...group.querySelectorAll('.dir-row')].map((row) => ({
            text: (row.innerText ?? '').replace(/\s+/g, ' ').trim(),
            labels: [...row.querySelectorAll('.row-action')].map((button) => button.getAttribute('aria-label'))
          }))
        }))
      )
    const changesOrder = (await rowActionLabels())[1]
    const modifiedOrder = changesOrder.files.find((row) => row.text.includes('a.txt'))?.labels ?? []
    const untrackedOrder = changesOrder.files.find((row) => row.text.includes('new.txt'))?.labels ?? []
    checks.push({
      name: `${scheme} changes rows show discard before stage`,
      ok:
        modifiedOrder.join('|') === 'Discard changes|Stage file' &&
        untrackedOrder.join('|') === 'Discard changes|Stage file' &&
        modifiedOrder.join('|') !== 'Stage file|Discard changes' &&
        changesOrder.dirs.every((row) => row.labels.join('|') === 'Stage file'),
      detail: changesOrder
    })
    const clickRowAction = (groupIndex, rowText, label) =>
      page.evaluate(
        ({ groupIndex, rowText, label }) => {
          const group = document.querySelectorAll('.change-group')[groupIndex]
          const row = [...(group?.querySelectorAll('.file-row') ?? [])].find((item) => item.innerText.includes(rowText))
          const button = [...(row?.querySelectorAll('.row-action') ?? [])].find((item) => item.getAttribute('aria-label') === label)
          if (!button) {
            return 'missing'
          }
          button.click()
          return 'ok'
        },
        { groupIndex, rowText, label }
      )
    await page.waitForFunction(() => document.querySelectorAll('.change-group')[1]?.querySelector('.group-count')?.textContent === '3', undefined, { timeout: 5000 })
    await clickRowAction(1, 'a.txt', 'Stage file')
    await page.waitForFunction(
      () => {
        const groups = [...document.querySelectorAll('.change-group')]
        return groups[0]?.querySelector('.group-count')?.textContent === '1'
      },
      undefined,
      { timeout: 10000 }
    )
    const groupsStaged = await groupText()
    checks.push({
      name: `${scheme} stage moves one row into the staged group`,
      ok:
        groupsStaged[0].count === '1' &&
        groupsStaged[0].bulk === 'Unstage all changes' &&
        groupsStaged[0].actions === 1 &&
        groupsStaged[1].count === '2',
      detail: groupsStaged
    })
    const stagedOrder = await rowActionLabels()
    checks.push({
      name: `${scheme} staged rows keep the unstage action`,
      ok:
        stagedOrder[0].files.length === 1 &&
        stagedOrder[0].files.every((row) => row.labels.join('|') === 'Unstage file'),
      detail: stagedOrder[0]
    })
    await clickRowAction(0, 'a.txt', 'Unstage file')
    try {
      await page.waitForFunction(
        () => {
          const groups = [...document.querySelectorAll('.change-group')]
          return groups[0]?.querySelector('.group-count')?.textContent === '0'
        },
        undefined,
        { timeout: 10000 }
      )
    } catch (error) {
      throw new Error('unstage did not land')
    }
    const groupsRestored = await groupText()
    checks.push({
      name: `${scheme} unstage restores the row to the changes group`,
      ok: groupsRestored[0].count === '0' && groupsRestored[1].count === '3',
      detail: groupsRestored
    })
    const modifiedRow = page.locator('.change-group').nth(1).locator('.file-row', { hasText: 'a.txt' }).first()
    await modifiedRow.hover()
    const fileHover = await modifiedRow.evaluate((el) => getComputedStyle(el).backgroundColor)
    await modifiedRow.click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    const popup = await page.locator('.row-menu').evaluate((el) => getComputedStyle(el).backgroundColor)
    checks.push({ name: `${scheme} popup surface`, ok: popup === themeTokens[scheme].popover, detail: popup })
    const fileMenuItems = await page.locator('.row-menu button').allTextContents()
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelectorAll('.row-menu').length === 0, undefined, { timeout: 5000 })
    checks.push({
      name: `${scheme} file context menu offers the row writes and the path copy`,
      ok:
        fileMenuItems.includes('Open changes') &&
        fileMenuItems.includes('Stage file') &&
        fileMenuItems.includes('Discard changes') &&
        fileMenuItems.includes('Copy relative path') &&
        !fileMenuItems.includes('Unstage file'),
      detail: fileMenuItems
    })
    await page.locator('.change-group').nth(1).locator('.file-row', { hasText: 'new.txt' }).first().click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    const untrackedItems = await page.locator('.row-menu button').allTextContents()
    await page.locator('.row-menu button', { hasText: 'Delete file' }).click()
    await page.waitForSelector('[role="alertdialog"]', { timeout: 5000 })
    const discardCopy = await page.locator('[role="alertdialog"] .dialog-body').textContent()
    await page.locator('[role="alertdialog"] button', { hasText: 'Cancel' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[role="alertdialog"]').length === 0, undefined, { timeout: 5000 })
    checks.push({
      name: `${scheme} untracked discard asks first and states the deletion`,
      ok:
        untrackedItems.includes('Delete file') &&
        typeof discardCopy === 'string' &&
        discardCopy.includes('deleted'),
      detail: { untrackedItems, discardCopy }
    })
    // Change-region geometry (DP-20261213-01): the submit button, the hint and the action row's
    // relative placement. The empty-message disabled geometry is recorded first and measured again
    // after the message is cleared, proving the disabled state keeps the button's size and alignment.
    const commitGeometryOf = () =>
      page.evaluate(() => {
        const actions = document.querySelector('.commit-actions')
        const submit = actions?.querySelector('button.commit-submit') ?? null
        if (actions === null || submit === null) {
          return null
        }
        const style = getComputedStyle(submit)
        const hint = actions.querySelector('.commit-box-hint')
        const actionsRect = actions.getBoundingClientRect()
        const submitRect = submit.getBoundingClientRect()
        const hintRect = hint === null ? null : hint.getBoundingClientRect()
        return {
          disabled: submit.disabled,
          minWidth: style.minWidth,
          minHeight: style.minHeight,
          padding: style.padding,
          gap: style.gap,
          width: submitRect.width,
          rightGap: actionsRect.right - submitRect.right,
          submitLeft: submitRect.left,
          hintRight: hintRect === null ? null : hintRect.right
        }
      })
    const commitDisabledBefore = await commitGeometryOf()
    // Commit box (DP-20261208-02): the WIP selection shows the message input, the generation icon
    // and the submit button; a typed, trimmed message enables submit. Nothing is committed here, so
    // the fixture history the later checks read stays as it was.
    const commitBox = await page.evaluate(() => ({
      boxes: document.querySelectorAll('.commit-box').length,
      textarea: document.querySelectorAll('.commit-box textarea').length,
      generate: document.querySelectorAll('.commit-box button.commit-generate').length,
      submitDisabled: document.querySelector('.commit-box button.commit-submit')?.disabled ?? null
    }))
    await page.fill('.commit-box textarea', 'smoke message')
    try {
      await page.waitForFunction(() => document.querySelector('.commit-box button.commit-submit')?.disabled === false, undefined, { timeout: 5000 })
    } catch (error) {
      const dbg = await page.evaluate(async () => ({
        value: document.querySelector('.commit-box textarea')?.value,
        disabled: document.querySelector('.commit-box button.commit-submit')?.disabled,
        html: document.querySelector('.commit-box')?.outerHTML?.slice(0, 600)
      }))
      throw new Error('commit box did not enable: ' + JSON.stringify(dbg))
    }
    const commitEnabled = await page.evaluate(() => document.querySelector('.commit-box button.commit-submit')?.disabled === false)
    const messageInput = page.locator('.commit-box textarea')
    const messageSize = () => messageInput.evaluate((input) => ({
      rows: input.rows,
      height: input.getBoundingClientRect().height,
      overflow: input.scrollHeight > input.clientHeight
    }))
    const single = await messageSize()
    await messageInput.fill('subject\n\nbody')
    const three = await messageSize()
    await messageInput.fill('line\n'.repeat(11))
    const twelve = await messageSize()
    await messageInput.fill('line\n'.repeat(15))
    const long = await messageSize()
    await messageInput.fill('')
    const cleared = await messageSize()
    checks.push({
      name: `${scheme} commit message grows to twelve rows, scrolls and shrinks on clear`,
      ok:
        single.rows === 2 && single.height === 56 &&
        three.rows === 3 && three.height > single.height &&
        twelve.rows === 12 && twelve.height > three.height && !twelve.overflow &&
        long.rows === 12 && long.height === twelve.height && long.overflow &&
        cleared.rows === 2 && cleared.height === single.height,
      detail: { single, three, twelve, long, cleared }
    })
    checks.push({
      name: `${scheme} commit box shows and enables on a typed message`,
      ok:
        commitBox.boxes === 1 &&
        commitBox.textarea === 1 &&
        commitBox.generate === 1 &&
        commitBox.submitDisabled === true &&
        commitEnabled === true,
      detail: { ...commitBox, commitEnabled }
    })
    // Button geometry (DP-20261213-01, TC-001~TC-006): every new check must fail on the old CSS —
    // 9px carets, 18px action buttons at 12px, a 2px gap and a submit button with no rule of its own
    // sitting first in the row — and pass once the sizing lands.
    await page.waitForFunction(() => document.querySelector('.commit-box button.commit-submit')?.disabled === true, undefined, { timeout: 5000 })
    await page.mouse.move(1, 1)
    const caretGeometry = await page.evaluate(() =>
      [...document.querySelectorAll('.search-select-trigger')].map((trigger) => {
        const caret = trigger.querySelector('.search-select-caret')
        const label = trigger.querySelector('.search-select-value')
        const original = label.textContent
        const measure = (text) => {
          label.textContent = text
          const left = trigger.getBoundingClientRect().left + trigger.clientLeft
          const arrow = caret.getBoundingClientRect()
          const value = label.getBoundingClientRect()
          return {
            start: value.left - left,
            end: left + trigger.clientWidth - arrow.right,
            gap: arrow.left - value.right,
            width: arrow.width,
            clipped: label.scrollWidth > label.clientWidth
          }
        }
        const short = measure('main')
        const long = measure('feature/' + 'long-name-'.repeat(10))
        label.textContent = original
        return {
          ariaHidden: caret.getAttribute('aria-hidden'),
          overflow: getComputedStyle(label).textOverflow,
          short, long
        }
      })
    )
    checks.push({
      name: `${scheme} repository and branch carets stay right-aligned at 14px`,
      ok: caretGeometry.length === 2 && caretGeometry.every(({ ariaHidden, overflow, short, long }) =>
        short.width === 14 && ariaHidden === 'true' && overflow === 'ellipsis' &&
        !short.clipped && long.clipped && short.width === long.width && short.width > 0 &&
        [short, long].every(({ start, end, gap }) => start === 24 && end === 6 && gap >= 4)
      ),
      detail: caretGeometry
    })
    const rowGeometry = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('.change-group')]
      const changes = groups[1] ?? null
      if (changes === null) {
        return null
      }
      // One pass returns the size, the glyph's font size and the current opacity (an unhovered row
      // action must be 0).
      const sizeOf = (button) => {
        const rect = button.getBoundingClientRect()
        const style = getComputedStyle(button)
        return { width: rect.width, height: rect.height, icon: button.querySelector('svg')?.getBoundingClientRect().width, opacity: style.opacity }
      }
      const fileRow = [...changes.querySelectorAll('.file-row')].find((row) => row.innerText.includes('a.txt')) ?? null
      const buttons = fileRow === null ? [] : [...fileRow.querySelectorAll('.row-action')]
      const discard = buttons.find((button) => button.getAttribute('aria-label') === 'Discard changes') ?? null
      const stage = buttons.find((button) => button.getAttribute('aria-label') === 'Stage file') ?? null
      const bulk = changes.querySelector('.group-action')
      const staged = groups[0] ?? null
      // Directory-row probe: the fixture's groups render no real .dir-row (an untracked directory
      // collapses into one file row), so the same file row is cloned into a dir-row carrying only
      // the stage button, measured, and removed (the cloning idiom of the height-limited list check).
      let dirProbe = null
      if (fileRow !== null) {
        const clone = fileRow.cloneNode(true)
        clone.classList.remove('file-row', 'selected')
        clone.classList.add('dir-row')
        for (const button of [...clone.querySelectorAll('.row-action')]) {
          if (button.getAttribute('aria-label') !== 'Stage file') {
            button.remove()
          }
        }
        fileRow.after(clone)
        const measured = [...clone.querySelectorAll('.row-action')]
        dirProbe = { count: measured.length, sizes: measured.map(sizeOf) }
        clone.remove()
      }
      return {
        fileCount: buttons.length,
        fileSizes: buttons.map(sizeOf),
        gap:
          discard !== null && stage !== null
            ? stage.getBoundingClientRect().left - discard.getBoundingClientRect().right
            : null,
        dirProbe,
        bulk: bulk === null ? null : { text: bulk.getAttribute('aria-label'), ...sizeOf(bulk) },
        stagedBulkCount: staged === null ? null : staged.querySelectorAll('.group-action').length
      }
    })
    const is24px = (size) => Math.abs(size.width - 24) <= 0.5 && Math.abs(size.height - 24) <= 0.5
    checks.push({
      name: `${scheme} changes row actions are 24px buttons with 14px icons`,
      ok:
        rowGeometry !== null &&
        rowGeometry.fileCount === 2 &&
        rowGeometry.fileSizes.every((size) => is24px(size) && size.icon === 14 && size.opacity === '0') &&
        rowGeometry.dirProbe !== null &&
        rowGeometry.dirProbe.count === 1 &&
        rowGeometry.dirProbe.sizes.every((size) => is24px(size) && size.icon === 14),
      detail: rowGeometry
    })
    checks.push({
      name: `${scheme} discard and stage buttons keep an 8px gap`,
      ok: rowGeometry !== null && rowGeometry.gap !== null && Math.abs(rowGeometry.gap - 8) <= 0.5,
      detail: rowGeometry
    })
    checks.push({
      name: `${scheme} changes group bulk action is a 24px button and an empty staged group omits it`,
      ok:
        rowGeometry !== null &&
        rowGeometry.bulk !== null &&
        rowGeometry.bulk.text === 'Stage all changes' &&
        is24px(rowGeometry.bulk) &&
        rowGeometry.bulk.icon === 14 &&
        rowGeometry.stagedBulkCount === 0,
      detail: rowGeometry
    })
    const commitGeometry = await commitGeometryOf()
    const commitNarrow = await page.evaluate(() => {
      const box = document.querySelector('.commit-box')
      const actions = document.querySelector('.commit-actions')
      const submit = actions?.querySelector('button.commit-submit') ?? null
      if (box === null || actions === null || submit === null) {
        return null
      }
      // Temporarily narrow the commit box: reading geometry forces a synchronous layout, so the
      // narrow width applies at once; the width is restored within the same evaluate.
      const savedWidth = box.style.width
      box.style.width = '220px'
      const actionsRect = actions.getBoundingClientRect()
      const submitRect = submit.getBoundingClientRect()
      const state = {
        overflow: actions.scrollWidth - actions.clientWidth,
        width: submitRect.width,
        rightGap: actionsRect.right - submitRect.right
      }
      box.style.width = savedWidth
      return state
    })
    checks.push({
      name: `${scheme} commit button hugs the action row's right edge at its minimum width`,
      ok:
        commitDisabledBefore !== null &&
        commitGeometry !== null &&
        commitGeometry.disabled === true &&
        commitGeometry.minWidth === '64px' &&
        commitGeometry.minHeight === '26px' &&
        commitGeometry.padding === '2px 8px' &&
        commitGeometry.gap === '4px' &&
        commitGeometry.width >= 64 && commitGeometry.width < 96 &&
        Math.abs(commitGeometry.rightGap) <= 1 &&
        commitGeometry.hintRight !== null &&
        commitGeometry.hintRight <= commitGeometry.submitLeft + 0.5,
      detail: { before: commitDisabledBefore, after: commitGeometry }
    })
    checks.push({
      name: `${scheme} empty-message disabled state keeps the commit button geometry`,
      ok:
        commitDisabledBefore !== null &&
        commitGeometry !== null &&
        Math.abs(commitDisabledBefore.width - commitGeometry.width) <= 0.5 &&
        Math.abs(commitDisabledBefore.rightGap - commitGeometry.rightGap) <= 0.5,
      detail: { before: commitDisabledBefore, after: commitGeometry }
    })
    checks.push({
      name: `${scheme} narrow commit box keeps the button full width and right aligned`,
      ok:
        commitNarrow !== null &&
        commitNarrow.overflow <= 1 &&
        commitGeometry !== null && commitNarrow.width === commitGeometry.width &&
        Math.abs(commitNarrow.rightGap) <= 1,
      detail: commitNarrow
    })
    // The generation control floats inside the message input's bottom-right corner (DP-20261211-02):
    // the button sits in its own wrap beside the textarea instead of the head row, and its icon is the
    // 24-viewBox stroke wand with sparkles rather than the old single filled star.
    const commitSurface = await page.locator('.commit-box textarea.commit-input').evaluate(el => getComputedStyle(el).backgroundColor)
    checks.push({ name: `${scheme} commit box uses input surface`, ok: commitSurface === expected.field, detail: commitSurface })
    const generatePlacement = await page.evaluate(() => {
      const button = document.querySelector('.commit-box button.commit-generate')
      const input = document.querySelector('.commit-box textarea.commit-input')
      const wrap = button?.parentElement ?? null
      const buttonRect = button?.getBoundingClientRect() ?? null
      const inputRect = input?.getBoundingClientRect() ?? null
      const svg = button?.querySelector('svg') ?? null
      const inputStyle = input ? getComputedStyle(input) : null
      const paths = svg ? [...svg.querySelectorAll('path')].map((path) => path.getAttribute('d') ?? '') : []
      return {
        inWrap: wrap?.classList.contains('commit-input-wrap') ?? false,
        inHead: button !== null && button.closest('.commit-box-head') !== null,
        inside:
          buttonRect !== null && inputRect !== null
            ? buttonRect.left >= inputRect.left &&
              buttonRect.top >= inputRect.top &&
              buttonRect.right <= inputRect.right &&
              buttonRect.bottom <= inputRect.bottom
            : false,
        gapRight: buttonRect !== null && inputRect !== null ? inputRect.right - buttonRect.right : null,
        gapBottom: buttonRect !== null && inputRect !== null ? inputRect.bottom - buttonRect.bottom : null,
        paddingRight: inputStyle !== null ? parseFloat(inputStyle.paddingRight) : null,
        paddingBottom: inputStyle !== null ? parseFloat(inputStyle.paddingBottom) : null,
        viewBox: svg?.getAttribute('viewBox') ?? null,
        pathCount: paths.length,
        wandPath: paths.some((d) => d.startsWith('m21.64 3.64'))
      }
    })
    checks.push({
      name: `${scheme} generate button floats inside the input corner with the wand icon`,
      ok:
        generatePlacement.inWrap &&
        generatePlacement.inHead === false &&
        generatePlacement.inside &&
        generatePlacement.gapRight !== null &&
        generatePlacement.gapRight >= 0 &&
        generatePlacement.gapRight <= 8 &&
        generatePlacement.gapBottom !== null &&
        generatePlacement.gapBottom >= 0 &&
        generatePlacement.gapBottom <= 8 &&
        generatePlacement.paddingRight !== null &&
        generatePlacement.paddingRight >= 32 &&
        generatePlacement.paddingBottom !== null &&
        generatePlacement.paddingBottom === 6 &&
        generatePlacement.viewBox === '0 0 24 24' &&
        generatePlacement.pathCount >= 2 &&
        generatePlacement.wandPath,
      detail: generatePlacement
    })
    // Change-region overflow layout (WIP file list overlap): the lower body is the single scroll
    // viewport, so a height-limited list keeps 24px rows, the staged group sits entirely above the
    // changes group, and the body stays scrollable. The check clones rows into the real artifact
    // trees, pins the region height for the measurement and removes everything again.
    const measurePinnedLayout = (treeCount, rowsPerTree) =>
      page.evaluate(
        ({ treeCount, rowsPerTree }) => {
          const region = document.querySelector('.lower-region')
          const body = document.querySelector('.lower-body')
          const area = document.querySelector('.file-area')
          const trees = [...area.querySelectorAll('.file-tree')].slice(0, treeCount)
          const sample = area.querySelector('.file-row')
          const savedFlex = region.style.flex
          const savedScroll = body.scrollTop
          // Few files must not fill the body at the natural region height (no scrollbar expected).
          const restScrollable = body.scrollHeight > body.clientHeight + 1
          region.style.flex = '0 0 180px'
          for (const tree of trees) {
            for (let i = 0; i < rowsPerTree; i += 1) {
              const clone = sample.cloneNode(true)
              clone.classList.add('overflow-check-row')
              tree.append(clone)
            }
          }
          const rects = trees.map((tree) =>
            [...tree.querySelectorAll('.file-row')].map((row) => row.getBoundingClientRect())
          )
          const layout = {
            groups: [...document.querySelectorAll('.change-group')].map(
              (group) => group.getBoundingClientRect().height
            ),
            trees: trees.map((tree) => tree.getBoundingClientRect().height),
            rows: rects.map((rows) => rows.length),
            rowHeights: rects.flat().map((rect) => rect.height),
            firstLastBottom: rects[0][rects[0].length - 1]?.bottom ?? null,
            secondFirstTop: rects[1]?.[0]?.top ?? null,
            scrollHeight: body.scrollHeight,
            clientHeight: body.clientHeight,
            restScrollable
          }
          for (const clone of area.querySelectorAll('.overflow-check-row')) {
            clone.remove()
          }
          region.style.flex = savedFlex
          body.scrollTop = savedScroll
          return layout
        },
        { treeCount, rowsPerTree }
      )
    const wipLayout = await measurePinnedLayout(2, 24)
    checks.push({
      name: `${scheme} height-limited WIP groups keep 24px rows and do not overlap`,
      ok:
        wipLayout.rows.length === 2 &&
        wipLayout.rows.every((count) => count >= 24) &&
        wipLayout.groups.length === 2 &&
        wipLayout.groups.every((height) => height > 0) &&
        wipLayout.rowHeights.every((height) => height >= 23.5 && height <= 24.5) &&
        wipLayout.firstLastBottom !== null &&
        wipLayout.secondFirstTop !== null &&
        wipLayout.firstLastBottom <= wipLayout.secondFirstTop + 0.5 &&
        wipLayout.scrollHeight > wipLayout.clientHeight,
      detail: wipLayout
    })
    // A commit row keeps one tree and no commit box: the same height limit must keep 24px rows and
    // a scrollable body, while the default small list stays free of a scrollbar.
    const commitRowSha = await page.evaluate(() => {
      const row = [...document.querySelectorAll('.table-row')].find((item) =>
        (item.querySelector('.message-cell')?.textContent ?? '').includes('Initial commit')
      )
      return row?.dataset.rowSha ?? null
    })
    if (commitRowSha === null) {
      throw new Error('visual smoke fixture has no Initial commit row')
    }
    await page.locator(`.table-row[data-row-sha="${commitRowSha}"] .message-cell`).click()
    await page.waitForFunction(() => document.querySelectorAll('.change-group').length === 0, undefined, { timeout: 5000 })
    await page.waitForSelector('.file-area .file-tree .file-row', { timeout: 5000 })
    const commitLayout = await measurePinnedLayout(1, 40)
    checks.push({
      name: `${scheme} height-limited commit file list keeps 24px rows and scrolls`,
      ok:
        commitLayout.rows[0] >= 40 &&
        commitLayout.rowHeights.every((height) => height >= 23.5 && height <= 24.5) &&
        commitLayout.scrollHeight > commitLayout.clientHeight &&
        commitLayout.restScrollable === false,
      detail: commitLayout
    })
    // Restore the default WIP selection the change-region checks above rely on.
    await page.locator('.table-row[data-row-sha="WIP"] .message-cell').click()
    await page.waitForFunction(
      () =>
        document.querySelector('.table-row[data-row-sha="WIP"]')?.classList.contains('selected') === true &&
        document.querySelectorAll('.change-group').length === 2,
      undefined,
      { timeout: 5000 }
    )
    // Refs presses (20261201 refs-badge click report): the primary badge selects the row like
    // the message press, '+N' toggles the expanded list, and an expanded item selects its row and
    // collapses the list.
    const badgeRow = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.table-row')]
      const index = rows.findIndex((row) => !row.classList.contains('selected') && !row.querySelector('.badge-more') && row.querySelector('.refs-cell button.badge:not(.badge-more)'))
      return { index, sha: index >= 0 ? rows[index].querySelector('.sha-cell')?.textContent?.trim() ?? '' : '' }
    })
    if (badgeRow.index < 0) {
      throw new Error('visual smoke fixture has no unselected row with a primary ref badge (without a +N counter)')
    }
    await page.locator('.table-row').nth(badgeRow.index).locator('button.badge:not(.badge-more)').first().click()
    await page.waitForFunction((sha) => document.querySelector('.selected-commit code')?.textContent === sha, badgeRow.sha, { timeout: 5000 })
    await page.waitForSelector('.file-row', { timeout: 5000 })
    const badgeState = await page.evaluate(() => ({
      selected: document.querySelectorAll('.table-row.selected').length,
      highlighted: document.querySelectorAll('.table-row.highlighted').length,
      files: document.querySelectorAll('.file-row, .dir-row').length,
      notices: document.querySelectorAll('.notice.accent').length
    }))
    // A repeat press on the selected badge changes nothing: the same row stays the only selection.
    await page.locator('.table-row').nth(badgeRow.index).locator('button.badge:not(.badge-more)').first().click()
    await page.waitForTimeout(100)
    const badgeRepeat = await page.evaluate(() => ({
      selected: document.querySelectorAll('.table-row.selected').length,
      highlighted: document.querySelectorAll('.table-row.highlighted').length,
      selectedSha: document.querySelector('.table-row.selected .sha-cell')?.textContent?.trim() ?? ''
    }))
    checks.push({ name: `${scheme} badge press selects the row`, ok: badgeState.selected === 1 && badgeState.highlighted === 0 && badgeState.files > 0 && badgeState.notices === 0 && badgeRepeat.selected === 1 && badgeRepeat.highlighted === 0 && badgeRepeat.selectedSha === badgeRow.sha, detail: { ...badgeState, repeat: badgeRepeat, sha: badgeRow.sha } })
    // Selected-commit short SHA in the header (DP-20261221-02 TC-007): selecting a commit switches
    // the title suffix to its 7-char short SHA with the full commit id as the tooltip.
    const headerSha = await page.evaluate(() => {
      const sha = document.querySelector('.upper-region .region-head .region-sha')
      const rowSha = document.querySelector('.table-row.selected')?.dataset.rowSha ?? ''
      return {
        rowSha,
        text: sha?.textContent ?? null,
        title: sha?.getAttribute('title') ?? null
      }
    })
    checks.push({
      name: `${scheme} header short SHA follows the selected commit`,
      ok:
        /^[0-9a-f]{40}$/.test(headerSha.rowSha) &&
        headerSha.text === ` · ${headerSha.rowSha.slice(0, 7)}` &&
        headerSha.title === headerSha.rowSha,
      detail: headerSha
    })
    // Header branch copy (DP-20261221-02 TC-005): the copy button writes the branch name through
    // the gesture clipboard path and shows the one-line result; a refused copy reports failure.
    await page.click('.region-branch button.icon-button')
    await page.waitForSelector('.notice.accent', { timeout: 5000 })
    const branchCopy = await page.evaluate(() => ({
      notice: document.querySelector('.notice.accent')?.textContent ?? '',
      texts: window.__copyProbe.texts
    }))
    checks.push({
      name: `${scheme} header branch copy writes the branch name`,
      ok: branchCopy.texts.at(-1) === 'main' && branchCopy.notice.includes('Copied'),
      detail: branchCopy
    })
    await page.evaluate(() => {
      window.__copyProbe.result = false
    })
    await page.click('.region-branch button.icon-button')
    await page.waitForFunction(
      () => [...document.querySelectorAll('.notice.danger')].some((notice) => notice.textContent.includes('Copy failed')),
      undefined,
      { timeout: 5000 }
    )
    const branchCopyFailed = await page.evaluate(() => ({
      notice: [...document.querySelectorAll('.notice.danger')].map((notice) => notice.textContent),
      texts: window.__copyProbe.texts
    }))
    checks.push({
      name: `${scheme} header branch copy reports a refused copy`,
      ok: branchCopyFailed.notice.some((text) => text.includes('Copy failed')) && branchCopyFailed.texts.at(-1) === 'main',
      detail: branchCopyFailed
    })
    await page.evaluate(() => {
      window.__copyProbe.result = true
    })
    await page.click('.notice.danger .notice-dismiss')
    await page.waitForFunction(() => document.querySelectorAll('.notice').length === 0, undefined, { timeout: 5000 })
    // '+N' toggles the expanded list: open, close, then open again for the expanded-item press.
    const moreRow = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.table-row')]
      const index = rows.findIndex((row) => !row.classList.contains('selected') && row.querySelector('.badge-more'))
      return { index, sha: index >= 0 ? rows[index].querySelector('.sha-cell')?.textContent?.trim() ?? '' : '' }
    })
    if (moreRow.index < 0) {
      throw new Error('visual smoke fixture has no row with a +N ref counter')
    }
    const morePress = page.locator('.table-row').nth(moreRow.index).locator('.badge-more')
    await morePress.hover()
    const layers = await morePress.evaluate((button) => {
      const row = button.closest('.table-row')
      const background = () => getComputedStyle(row).backgroundColor
      const hover = background()
      row.classList.add('selected')
      const selected = background()
      row.classList.remove('selected')
      return { hover, selected, restored: background(), actual: getComputedStyle(document.querySelector('.table-row.selected')).backgroundColor }
    })
    checks.push({
      name: `${scheme} selection outranks shared hover`,
      ok: fileHover === layers.hover && layers.hover === layers.restored && layers.selected === layers.actual &&
        layers.hover !== layers.selected,
      detail: { fileHover, layers }
    })
    await morePress.click()
    await page.waitForSelector('.refs-expanded', { timeout: 5000 })
    const other = scheme === 'dark' ? 'light' : 'dark'
    const themeChange = await page.evaluate(async ({ other, style }) => {
      const root = document.documentElement
      const original = { scheme: root.className, style: root.style.cssText }
      const area = document.querySelector('.upper-body')
      const height = area.style.maxHeight
      area.style.maxHeight = '140px'
      area.scrollTop = 30
      const snapshot = () => ({
        selected: document.querySelector('.table-row.selected')?.dataset.rowSha,
        expanded: document.querySelector('.refs-expanded')?.textContent,
        top: area.scrollTop
      })
      const read = () => ({
        state: snapshot(),
        lane: getComputedStyle(document.querySelector('.table-row.wip .graph-cell svg circle')).stroke,
        bg: getComputedStyle(document.body).backgroundColor,
        input: getComputedStyle(document.querySelector('input.search')).backgroundColor,
        head: getComputedStyle(document.querySelector('.table-head')).backgroundColor,
        row: getComputedStyle(document.querySelector('.table-row.selected')).backgroundColor
      })
      const apply = async (theme) => {
        root.className = theme.scheme
        root.style.cssText = theme.style
        window.__dispatch('theme', { colorScheme: theme.scheme })
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        return read()
      }
      const before = read()
      const after = await apply({ scheme: other, style })
      const reverted = await apply(original)
      area.style.maxHeight = height
      return { before, after, reverted }
    }, { other, style: themeStyle(other) })
    const { before, after, reverted } = themeChange
    checks.push({
      name: `${scheme} live theme change retains selection, expanded refs and scroll`,
      ok: before.state.top > 0 && !!before.state.selected && !!before.state.expanded &&
        JSON.stringify(before.state) === JSON.stringify(after.state) && JSON.stringify(before) === JSON.stringify(reverted) &&
        before.bg === backgrounds[scheme] &&
        after.bg === backgrounds[other] && before.lane !== after.lane && before.row !== after.row && before.head !== after.head && before.input !== after.input &&
        new Set([before.bg, before.head, before.input, before.row]).size === 4,
      detail: themeChange
    })
    const moreExpanded = await page.locator('.refs-expanded').count()
    // The expanded ref list keeps its plain text rows: no branch badge, so no status icons (REQ-012)
    const moreIconCount = await page.locator('.refs-expanded .refs-status-icon').count()
    await morePress.click()
    await page.waitForFunction(() => document.querySelectorAll('.refs-expanded').length === 0, undefined, { timeout: 5000 })
    const moreCollapsed = await page.locator('.refs-expanded').count()
    const moreSelection = await page.evaluate(() => document.querySelector('.selected-commit code')?.textContent ?? '')
    checks.push({ name: `${scheme} more toggle expands and collapses`, ok: moreExpanded === 1 && moreIconCount === 0 && moreCollapsed === 0 && moreSelection === badgeRow.sha, detail: { expanded: moreExpanded, icons: moreIconCount, collapsed: moreCollapsed, selectedSha: moreSelection, sha: moreRow.sha } })
    // An expanded item press selects its row and collapses the list.
    await morePress.click()
    await page.waitForSelector('.refs-expanded .expanded-ref', { timeout: 5000 })
    await page.locator('.refs-expanded .expanded-ref').first().click()
    await page.waitForFunction((sha) => document.querySelector('.selected-commit code')?.textContent === sha, moreRow.sha, { timeout: 5000 })
    await page.waitForSelector('.file-row', { timeout: 5000 })
    const expandedState = await page.evaluate(() => ({
      selected: document.querySelectorAll('.table-row.selected').length,
      highlighted: document.querySelectorAll('.table-row.highlighted').length,
      expanded: document.querySelectorAll('.refs-expanded').length
    }))
    checks.push({ name: `${scheme} expanded ref selects and collapses`, ok: expandedState.selected === 1 && expandedState.highlighted === 0 && expandedState.expanded === 0, detail: { ...expandedState, sha: moreRow.sha } })
    // Expanded-ref right-click menu (DP-20261221-02 TC-001 / TC-002): the HEAD row's '+N' expands
    // its remote-tracking ref; right-clicking that item opens the full commit-row menu, selects
    // its row without collapsing the list, and copies the clicked ref's full name; Escape closes
    // the menu and keeps the list expanded.
    const headCommitRow = page.locator('.table-row', {
      has: page.locator('.message-cell', { hasText: 'Release [ready]' })
    })
    const headCommitSha = (await headCommitRow.getAttribute('data-row-sha')) ?? ''
    const headCommitMore = headCommitRow.locator('.badge-more')
    await page.locator('.message-cell', { hasText: 'Mainline second commit' }).click()
    await page.waitForFunction(
      () => document.querySelector('.table-row.selected .message-cell')?.textContent === 'Mainline second commit',
      undefined,
      { timeout: 5000 }
    )
    await headCommitMore.click()
    await page.waitForSelector('.refs-expanded .expanded-ref', { timeout: 5000 })
    const expandedLabels = await page.locator('.refs-expanded .expanded-ref').allTextContents()
    await page.locator('.refs-expanded .expanded-ref').first().click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    const refMenuState = await page.evaluate(() => ({
      items: [...document.querySelectorAll('.row-menu .popup-menu-item')].map((item) => item.textContent ?? ''),
      separators: document.querySelectorAll('.row-menu .popup-menu-separator').length,
      selectedSha: document.querySelector('.table-row.selected')?.dataset.rowSha ?? '',
      expanded: document.querySelectorAll('.refs-expanded').length
    }))
    checks.push({
      name: `${scheme} expanded ref right-click opens the row menu and keeps the list`,
      ok:
        headCommitSha.length === 40 &&
        expandedLabels.some((label) => label.includes('origin/main')) &&
        refMenuState.selectedSha === headCommitSha &&
        refMenuState.expanded === 1 &&
        refMenuState.separators === 2 &&
        ['Copy branch name', 'Copy Git URL', 'Copy workspace path'].every((label) => refMenuState.items.includes(label)),
      detail: { ...refMenuState, headCommitSha, labels: expandedLabels }
    })
    await page.click('.row-menu .popup-menu-item:has-text("Copy branch name")')
    await page.waitForFunction(
      () => [...document.querySelectorAll('.notice.accent')].some((notice) => notice.textContent.includes('Copied')),
      undefined,
      { timeout: 5000 }
    )
    const refCopyState = await page.evaluate(() => ({
      notice: document.querySelector('.notice.accent')?.textContent ?? '',
      copied: window.__copyProbe.texts.at(-1) ?? null,
      expanded: document.querySelectorAll('.refs-expanded').length,
      menuOpen: document.querySelectorAll('.row-menu').length
    }))
    checks.push({
      name: `${scheme} expanded remote ref copies the full ref name`,
      ok:
        refCopyState.copied === 'origin/main' &&
        refCopyState.notice.includes('Copied') &&
        refCopyState.expanded === 1 &&
        refCopyState.menuOpen === 0,
      detail: refCopyState
    })
    await page.click('.notice.accent .notice-dismiss')
    await page.waitForFunction(() => document.querySelectorAll('.notice.accent').length === 0, undefined, { timeout: 5000 })
    await page.locator('.refs-expanded .expanded-ref').first().click({ button: 'right' })
    await page.waitForSelector('.row-menu', { timeout: 5000 })
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelectorAll('.row-menu').length === 0, undefined, { timeout: 5000 })
    const refEscapeState = await page.evaluate(() => ({ expanded: document.querySelectorAll('.refs-expanded').length }))
    checks.push({
      name: `${scheme} Escape closes the expanded-ref menu and keeps the list`,
      ok: refEscapeState.expanded === 1,
      detail: refEscapeState
    })
    await headCommitMore.click()
    await page.waitForFunction(() => document.querySelectorAll('.refs-expanded').length === 0, undefined, { timeout: 5000 })
    await page.locator('.upper-body').evaluate((el) => {
      el.scrollTop = 0
    })
    // Header interactions (DP-20261130-03): double-clicking the sha separator fits the column on
    // its left (datetime) to its content; the header menu opens on right-click, closes on Escape,
    await page.locator('.col-resize').nth(5).dblclick()
    await page.waitForTimeout(150)
    const templateFitted = await page.evaluate(() => document.querySelector('.table-head').style.gridTemplateColumns)
    const headBox = await page.locator('.table-head').boundingBox()
    const rightClickHeader = async () => {
      await page.mouse.click(headBox.x + headBox.width - 60, headBox.y + 8, { button: 'right' })
      await page.waitForSelector('.col-menu', { timeout: 5000 })
    }
    await rightClickHeader()
    const menuCopy = await page.textContent('.col-menu')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(100)
    const menuClosedByEscape = await page.locator('.col-menu').count() === 0
    await rightClickHeader()
    await page.locator('.col-menu-item', { hasText: 'Show changes column' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.col-resize').length === 7)
    await page.waitForSelector('.table-row:not(.wip) .changes-cell .line-stats .added', { timeout: 5000 })
    await page.mouse.move(1, 1)
    await page.screenshot({ path: join(outDir, `git-graph-counts-${scheme}.png`) })
    await checkSummary('commit')
    const shownColumns = await page.evaluate(() => ({
      counts: [...document.querySelectorAll('.table-row:not(.wip) .changes-cell .line-stats')].map(stats => ({
        files: stats.previousElementSibling?.textContent,
        plus: stats.querySelector('.added')?.textContent,
        minus: stats.querySelector('.removed')?.textContent,
        colors: [...stats.children].map(el => getComputedStyle(el).color)
      })),
      handles: document.querySelectorAll('.col-resize').length,
      changesTexts: [...document.querySelectorAll('.table-row .changes-cell')].map((cell) => cell.textContent)
    }))
    await rightClickHeader()
    await page.locator('.col-menu-item', { hasText: 'Show changes column' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.col-resize').length === 6)
    const hiddenColumns = await page.evaluate(() => ({
      handles: document.querySelectorAll('.col-resize').length,
      changesTexts: [...document.querySelectorAll('.table-row .changes-cell')].length
    }))
    const fixedTracks = templateFitted.replace(/minmax\([^)]+\)/, '')
    const fittedDatetime = Number((fixedTracks.match(/(\d+)px/g) ?? [])[3]?.replace('px', ''))
    checks.push({ name: `${scheme} separator double-click fits datetime`, ok: fittedDatetime === 144, detail: templateFitted })
    checks.push({ name: `${scheme} header menu opens`, ok: menuCopy.includes('Show changes column'), detail: menuCopy })
    checks.push({ name: `${scheme} header menu closes on Escape`, ok: menuClosedByEscape, detail: menuClosedByEscape })
    checks.push({ name: `${scheme} showing changes column adds its handle`, ok: shownColumns.handles === 7 && shownColumns.changesTexts.length > 0, detail: shownColumns })
    checks.push({
      name: `${scheme} file count and colored line counts`,
      ok: shownColumns.counts.length > 0 && shownColumns.counts.every(({ files, plus, minus, colors }) =>
        /^\d+$/.test(files) && /^\+\d+$/.test(plus) && /^-\d+$/.test(minus) && new Set(colors).size === (plus === '+0' && minus === '-0' ? 1 : 2)),
      detail: shownColumns.counts
    })
    checks.push({ name: `${scheme} hiding changes column removes it`, ok: hiddenColumns.handles === 6 && hiddenColumns.changesTexts === 0, detail: hiddenColumns })
    // Showing the column re-fetches the page for statistics, but it keeps the selected row (and so
    // the loaded file list) — the shot below must still show a selected row and its files.
    checks.push({
      name: `${scheme} column toggle keeps the selection and its file list`,
      ok:
        (await page.locator('.table-row.selected').count()) === 1 &&
        (await page.locator('.file-row, .dir-row').count()) > 0,
      detail: {
        selected: await page.locator('.table-row.selected').count(),
        files: await page.locator('.file-row, .dir-row').count()
      }
    })
    // Searchable pickers (DP-20261201-03): the repository dropdown opens and lists its options;
    await page.click('[aria-label="Repository"]')
    await page.waitForSelector('.search-select-panel', { timeout: 5000 })
    const pickerSurface = await page.locator('.search-select-input').evaluate(el => getComputedStyle(el).backgroundColor)
    checks.push({ name: `${scheme} picker search uses input surface`, ok: pickerSurface === expected.field, detail: pickerSurface })
    await page.waitForSelector('.repo-picker .search-select-option')
    const repoOptions = await page.locator('.repo-picker .search-select-option').evaluateAll(rows =>
      rows.map(row => ({ text: row.textContent, badge: row.querySelector('.search-select-badge')?.textContent }))
    )
    const rootBadge = await page.locator('.repo-picker .search-select-trigger .search-select-badge').allTextContents()
    const repoPickerWidths = await page.evaluate(() => {
      const picker = document.querySelector('.search-select.repo-picker')
      const trigger = picker?.querySelector('.search-select-trigger')
      const panel = picker?.querySelector('.search-select-panel')
      return {
        trigger: trigger ? Math.round(trigger.getBoundingClientRect().width) : null,
        rowHeights: [...picker.querySelectorAll('.search-select-option')].map(row => row.offsetHeight),
        badgeGaps: [...picker.querySelectorAll('.search-select-value + .search-select-badge')].map(badge =>
          badge.getBoundingClientRect().left - badge.previousElementSibling.getBoundingClientRect().right
        ),
        panel: panel ? Math.round(panel.getBoundingClientRect().width) : null
      }
    })
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelectorAll('.search-select-panel').length === 0, undefined, { timeout: 5000 })
    checks.push({
      name: `${scheme} repository picker opens with its options`,
      ok:
        repoOptions.length === 2 &&
        repoPickerWidths.rowHeights.every(height => height === 28) &&
        repoPickerWidths.badgeGaps.length === 2 && repoPickerWidths.badgeGaps.every(gap => gap === 8) &&
        rootBadge.length === 1 && rootBadge[0] === 'Root' &&
        repoOptions.some(row => row.badge === 'Root' && !row.text.includes('(workspace root)')) &&
        repoOptions.some(row => row.text.startsWith('sub') && !row.badge),
      detail: { repoOptions, rootBadge }
    })
    checks.push({
      name: `${scheme} repository picker expands with its panel`,
      ok: repoPickerWidths.trigger > 250 && repoPickerWidths.panel === repoPickerWidths.trigger,
      detail: repoPickerWidths
    })
    await page.click('[aria-label="Repository"]')
    await page.waitForSelector('.search-select-panel', { timeout: 5000 })
    await page.fill('.search-select-input', 'sub')
    await page.waitForFunction(() => document.querySelectorAll('.search-select-option').length === 1, undefined, { timeout: 5000 })
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      () => [...document.querySelectorAll('.message-cell')].some((cell) => cell.textContent === 'Sub repo commit'),
      undefined,
      { timeout: 15000 }
    )
    const subBranchState = await page.evaluate(() => ({
      branch: document.querySelector('.upper-region .region-branch-name')?.textContent ?? null,
      title: document.querySelector('.upper-region .region-branch-name')?.getAttribute('title') ?? null
    }))
    checks.push({
      name: `${scheme} header branch follows the repository switch`,
      ok: subBranchState.branch === 'sub-trunk' && subBranchState.title === 'sub-trunk',
      detail: subBranchState
    })
    const fetchControl = page.locator('.toolbar .fetch-button')
    await fetchControl.hover()
    const disabledTip = page.getByRole('tooltip')
    await disabledTip.waitFor({ state: 'visible', timeout: 2000 })
    assert.match(await disabledTip.textContent(), /Fetch.*Update Orca/s)
    const disabledFetch = await fetchControl.evaluate(el => ({
      disabled: el.disabled, opacity: getComputedStyle(el).opacity, color: getComputedStyle(el).backgroundColor
    }))
    checks.push({
      name: `${scheme} disabled fetch ignores hover`,
      ok: disabledFetch.disabled && disabledFetch.opacity === '0.5' && disabledFetch.color === expected.rest,
      detail: disabledFetch
    })
    const repoSwitchState = await page.evaluate(() => ({
      repoValue: document.querySelector('[aria-label="Repository"] .search-select-value')?.textContent ?? '',
      branchValue: document.querySelector('[aria-label="Mainline"] .search-select-value')?.textContent ?? '',
      messages: [...document.querySelectorAll('.message-cell')].map((cell) => cell.textContent)
    }))
    await page.click('[aria-label="Repository"]')
    await page.waitForSelector('.search-select-panel', { timeout: 5000 })
    await page.fill('.search-select-input', 'workspace root')
    await page.waitForFunction(() => document.querySelectorAll('.search-select-option').length === 1, undefined, { timeout: 5000 })
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      () => [...document.querySelectorAll('.message-cell')].some((cell) => cell.textContent === 'Merge feature branch'),
      undefined,
      { timeout: 15000 }
    )
    const rootBranchAfterSwitch = await page.locator('.upper-region .region-branch-name').textContent()
    checks.push({
      name: `${scheme} header branch restores when returning to the workspace root`,
      ok: rootBranchAfterSwitch === 'main',
      detail: rootBranchAfterSwitch
    })
    checks.push({
      name: `${scheme} repository picker switches repositories and resets the branch filter`,
      ok:
        repoSwitchState.repoValue.startsWith('sub') &&
        repoSwitchState.branchValue === 'Current branch (HEAD)' &&
        repoSwitchState.messages.includes('Sub repo commit') &&
        !repoSwitchState.messages.includes('Merge feature branch'),
      detail: repoSwitchState
    })
    await page.click('[aria-label="Mainline"]')
    await page.waitForSelector('.search-select-panel', { timeout: 5000 })
    await page.waitForSelector('.branch-picker .search-select-option')
    const options = await page.locator('.search-select-option').allTextContents()
    const reviewSha = (await git(fixture, 'rev-parse', 'review/isolated')).trim()
    const branchPickerWidths = await page.evaluate(() => {
      const picker = document.querySelector('.search-select.branch-picker')
      const trigger = picker?.querySelector('.search-select-trigger')
      const panel = picker?.querySelector('.search-select-panel')
      return {
        trigger: trigger ? Math.round(trigger.getBoundingClientRect().width) : null,
        panel: panel ? Math.round(panel.getBoundingClientRect().width) : null
      }
    })
    checks.push({
      name: `${scheme} branch picker expands with its panel`,
      ok: branchPickerWidths.trigger > 250 && branchPickerWidths.panel === branchPickerWidths.trigger,
      detail: branchPickerWidths
    })
    await page.fill('.search-select-input', 'review/isolated')
    await page.waitForFunction(() => document.querySelectorAll('.search-select-option').length === 1)
    const filteredBranch = await page.locator('.search-select-option').textContent()
    await page.keyboard.press('Enter')
    await waitForTip(page, reviewSha)
    const focusState = await page.evaluate(({ headSha, reviewSha }) => {
      const rows = [...document.querySelectorAll('.table-row')]
      const x = sha => Number(rows.find(row => row.dataset.rowSha === sha)?.querySelector('.graph-cell circle')?.getAttribute('cx'))
      return {
        marked: document.querySelectorAll('.table-row.highlighted, .table-row.dimmed').length,
        wipRows: document.querySelectorAll('.table-row.wip').length,
        messages: rows.map(row => row.classList.contains('wip') ? 'WIP' : row.querySelector('.message-cell').textContent),
        head: x(headSha),
        wip: x('WIP'),
        tip: x(reviewSha),
        root: Number(rows.at(-1).querySelector('.graph-cell circle').getAttribute('cx')),
        readFailed: [...document.querySelectorAll('.notice.danger')].some(notice => notice.textContent.includes('Read failed')),
        branchValue: document.querySelector('[aria-label="Mainline"] .search-select-value').textContent,
        detailPath: document.querySelector('.file-open')?.title
      }
    }, { headSha, reviewSha })
    checks.push({
      name: `${scheme} mainline picker pins a local branch without filtering or moving WIP off HEAD`,
      ok: options.length === 4 && options[0] === 'Current branch (HEAD)' && !options.includes('All branches') &&
        ['main', 'feature/very-long-branch-name-for-refs-cell', 'review/isolated'].every(name => options.some(label => label.startsWith(name))) &&
        filteredBranch.includes('review/isolated') && focusState.branchValue === 'review/isolated' &&
        focusState.tip === 11 && focusState.root === 11 && focusState.head > 11 && focusState.wip === focusState.head &&
        focusState.wipRows === 1 && !focusState.marked && !focusState.readFailed && focusState.detailPath === 'extra-9.txt' &&
        JSON.stringify(focusState.messages) === JSON.stringify(initial.rows.map(row => row.message)),
      detail: { options, filteredBranch, ...focusState }
    })
    await page.screenshot({ path: join(outDir, `selected-mainline-${scheme}.png`) })
    const focusOpacity = await page.evaluate(() => {
      const effectiveOpacity = (el) => {
        let value = 1
        for (let node = el; node !== null; node = node.parentElement) {
          const own = Number(getComputedStyle(node).opacity)
          if (Number.isFinite(own)) value *= own
        }
        return Math.round(value * 1000) / 1000
      }
      const rows = [...document.querySelectorAll('.table-row')]
      const graphPaths = (row) =>
        [...row.querySelectorAll('.graph-cell svg :is(path,circle)')].map((path) => ({
          effective: effectiveOpacity(path),
          own: Number(getComputedStyle(path).opacity),
          stroke: path.getAttribute('stroke'),
          d: path.getAttribute('d')
        }))
      const textCells = (row) =>
        [...row.querySelectorAll('.message-cell')].map((cell) => ({
          effective: effectiveOpacity(cell),
          own: Number(getComputedStyle(cell).opacity)
        }))
      const connector = (row) => {
        const link = row.querySelector('.refs-cell > .refs-link')
        const bridge = row.querySelector('.graph-cell > span.refs-bridge')
        return {
          link: link === null ? null : effectiveOpacity(link),
          bridge: bridge === null ? null : effectiveOpacity(bridge)
        }
      }
      return rows.map(row => ({
        sha: row.dataset.rowSha, graph: graphPaths(row), text: textCells(row), connector: connector(row)
      }))
    })
    checks.push({
      name: `${scheme} selected branch keeps every lane and message fully visible`,
      ok: focusOpacity.length === initial.rows.length &&
        focusOpacity.every(row => row.graph.length && row.graph.every(path => path.effective === 1 && path.own === 1)) &&
        focusOpacity.every(row => row.text.length && row.text.every(cell => cell.effective === 1)) &&
        focusOpacity.some(row => row.connector.bridge !== null) &&
        focusOpacity.every(row => row.connector.link === null || row.connector.link === 1) &&
        focusOpacity.every(row => row.connector.bridge === row.connector.link),
      detail: focusOpacity
    })
    await page.waitForTimeout(300)
    // Final-state flush (REQ-002): after every interaction above — including the double-click on
    // the last column's handle and the drag/fit steps — the table must still hug the body's
    // padding box with no sideways scroll, so the screenshot cannot hide a programmatic shift.
    const finalFlush = await measureFlush()
    checks.push({
      name: `${scheme} final state keeps the table flush with no sideways scroll`,
      ok: Math.abs(finalFlush.leftGap) <= 0.5 && Math.abs(finalFlush.rightGap) <= 0.5 && finalFlush.scrollLeft === 0,
      detail: finalFlush
    })
    const out = join(outDir, `20261201-visual-${scheme}.png`)
    const stats = await page.evaluate(() => {
      // The panel frame paints the lane graph as inline SVG; the graph column must stay visible
      const svg = document.querySelector('.graph-cell svg')
      const path = svg?.querySelector('path')
      const circle = svg?.querySelector('circle')
      return {
        rows: document.querySelectorAll('.table-row').length,
        resizeHandles: document.querySelectorAll('.col-resize').length,
        changesTexts: [...document.querySelectorAll('.table-row .changes-cell')].map((cell) => cell.textContent),
        svgPaths: document.querySelectorAll('.graph-cell svg path').length,
        svgCircles: document.querySelectorAll('.graph-cell svg circle').length,
        firstPathStroke: path ? getComputedStyle(path).stroke : null,
        firstCircleFill: circle ? getComputedStyle(circle).fill : null,
        selected: document.querySelectorAll('.table-row.selected').length,
        highlighted: document.querySelectorAll('.table-row.highlighted').length,
        dimmed: document.querySelectorAll('.table-row.dimmed').length,
        files: document.querySelectorAll('.file-row, .dir-row').length,
        errors: window.__errors.slice()
      }
    })
    await page.screenshot({ path: out, fullPage: false })
    // Region splitter (DP-20261209-02, TC-005): the separator between the commit history and the
    // changes region must drag both heights, persist the ratio, restore it on a reopened panel and
    // disappear while either region is collapsed. Runs after the layout screenshots above so a
    // splitter drag cannot shift the existing visual baseline.
    const shotIndex = scheme === 'dark' ? ['01', '02'] : ['03', '04']
    /** Splitter centre in viewport coordinates (the element itself fills the 4px gap). */
    const splitPoint = () =>
      page.evaluate(() => {
        const rect = document.querySelector('.region-split').getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })
    /** Drag the splitter by one vertical delta; returns the measurements before/after. */
    const dragSplit = async (deltaY) => {
      const before = await regionSplitStats(page)
      const point = await splitPoint()
      await page.mouse.move(point.x, point.y)
      await page.mouse.down()
      await page.mouse.move(point.x, point.y + deltaY, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(120)
      return { before, after: await regionSplitStats(page) }
    }
    const defaultSplit = await regionSplitStats(page)
    checks.push({
      name: `${scheme} region splitter separates both regions with separator semantics`,
      ok:
        defaultSplit !== null &&
        defaultSplit.role === 'separator' &&
        defaultSplit.orientation === 'horizontal' &&
        defaultSplit.focusable &&
        defaultSplit.valueNow === 25 &&
        defaultSplit.valueMin === 10 &&
        defaultSplit.valueMax === 90 &&
        Math.abs(defaultSplit.gapPx - 4) <= 0.5,
      detail: defaultSplit
    })
    await page.screenshot({ path: join(outDir, `20261209-${shotIndex[0]}-region-split-default-${scheme}.png`) })
    // Hit band (AC-006, D-001): the pointer target must stay within 2px of the splitter box so it
    // cannot take clicks from the last commit row or the collapse button. A 1px scan measures the
    // real band; the old 16px ::before reached 6px into each region and stole those clicks.
    // The row probe alone proves nothing: the fixture has 4 rows and its last row sits ~483px
    // above the splitter, so even the old 16px band left rowBottom=false — that is why we do not
    // need 60 rows. The real invariant is geometric: the splitter box top equals the upper
    // region's bottom, .upper-body reserves 6px padding-bottom below the table, and the ::before
    // may intrude only 2px into it. 6px - 2px = 4px of clearance holds for any row count or
    // scroll position; the old 16px band intruded 8px and yields negative clearance, so the
    // clearance assertion fails on it.
    const hitBand = await page.evaluate(() => {
      const split = document.querySelector('.region-split')
      const rows = document.querySelectorAll('.table-row')
      const row = rows[rows.length - 1]
      const button = document.querySelector('.lower-region .region-head button')
      const upperBody = document.querySelector('.upper-body')
      const splitRect = split.getBoundingClientRect()
      const upperRect = document.querySelector('.upper-region').getBoundingClientRect()
      const rowRect = row.getBoundingClientRect()
      const buttonRect = button.getBoundingClientRect()
      const x = splitRect.left + splitRect.width / 2
      const hitsSplitter = (px, y) => {
        const hit = document.elementFromPoint(px, y)
        return hit !== null && hit.closest('.region-split') !== null
      }
      let bandTop = null
      let bandBottom = null
      for (let y = Math.floor(splitRect.top) - 16; y <= Math.ceil(splitRect.bottom) + 16; y += 1) {
        if (hitsSplitter(x, y)) {
          if (bandTop === null) bandTop = y
          bandBottom = y
        }
      }
      const bandIntrusion = Math.abs(parseFloat(getComputedStyle(split, '::before').top))
      const upperBodyPadBottom = parseFloat(getComputedStyle(upperBody).paddingBottom)
      return {
        bandTopOffset: bandTop === null ? null : bandTop - Math.floor(splitRect.top),
        bandBottomOffset: bandBottom === null ? null : bandBottom - Math.floor(splitRect.bottom),
        splitTopGap: splitRect.top - upperRect.bottom,
        bandIntrusion,
        upperBodyPadBottom,
        clearance: upperBodyPadBottom - bandIntrusion,
        center: hitsSplitter(x, splitRect.top + splitRect.height / 2),
        rowBottom: hitsSplitter(rowRect.left + rowRect.width / 2, rowRect.bottom - 1),
        buttonTop: hitsSplitter(buttonRect.left + buttonRect.width / 2, buttonRect.top + 1)
      }
    })
    checks.push({
      name: `${scheme} region splitter hit band stays inside its own gap`,
      ok:
        hitBand.bandTopOffset !== null &&
        hitBand.bandTopOffset === -2 &&
        hitBand.bandBottomOffset !== null &&
        hitBand.bandBottomOffset === 2 &&
        Math.abs(hitBand.splitTopGap) <= 0.5 &&
        hitBand.bandIntrusion === 2 &&
        hitBand.clearance >= 4 &&
        hitBand.center &&
        !hitBand.rowBottom &&
        !hitBand.buttonTop,
      detail: hitBand
    })
    // Hover/focus highlight (AC-005): the 2px line stays transparent at rest and lights up with the
    // ring token while hovered or focused; forced pseudo states paint it in headless Chromium.
    const splitCdp = await page.context().newCDPSession(page)
    await splitCdp.send('DOM.enable')
    await splitCdp.send('CSS.enable')
    const { root: splitRoot } = await splitCdp.send('DOM.getDocument', { depth: -1 })
    const { nodeId: splitNodeId } = await splitCdp.send('DOM.querySelector', {
      nodeId: splitRoot.nodeId,
      selector: '.region-split'
    })
    const splitLineColor = () =>
      page.evaluate(() => getComputedStyle(document.querySelector('.region-split'), '::after').backgroundColor)
    const splitLineRest = await splitLineColor()
    await splitCdp.send('CSS.forcePseudoState', { nodeId: splitNodeId, forcedPseudoClasses: ['hover'] })
    const splitLineHover = await splitLineColor()
    await splitCdp.send('CSS.forcePseudoState', { nodeId: splitNodeId, forcedPseudoClasses: ['focus-visible'] })
    const splitLineFocus = await splitLineColor()
    await splitCdp.send('CSS.forcePseudoState', { nodeId: splitNodeId, forcedPseudoClasses: [] })
    await splitCdp.detach()
    checks.push({
      name: `${scheme} region splitter highlights on hover and focus`,
      ok:
        splitLineRest === 'rgba(0, 0, 0, 0)' &&
        splitLineHover === themeTokens[scheme].ring &&
        splitLineFocus === themeTokens[scheme].ring,
      detail: { rest: splitLineRest, hover: splitLineHover, focus: splitLineFocus }
    })
    // Dragging up (negative delta) grows the lower region and shrinks the upper one: the splitter
    // follows the pointer, matching the user gesture.
    const grown = await dragSplit(-120)
    const totalPx = grown.before.upperPx + grown.before.lowerPx
    const expectedShare = (grown.before.lowerPx + 120) / totalPx
    checks.push({
      name: `${scheme} region splitter drag moves both regions and persists the ratio`,
      ok:
        Math.abs(grown.after.lowerPx - grown.before.lowerPx - 120) <= 8 &&
        Math.abs(grown.after.upperPx - grown.before.upperPx + 120) <= 8 &&
        grown.after.stored !== null &&
        Math.abs(grown.after.stored - expectedShare) <= 0.01 &&
        grown.after.stored > 0.1 &&
        grown.after.stored < 0.9,
      detail: { before: grown.before, after: grown.after, expectedShare }
    })
    await page.screenshot({ path: join(outDir, `20261209-${shotIndex[1]}-region-split-dragged-${scheme}.png`) })
    const extreme = await dragSplit(-2000)
    // The 96px region floor is unreachable on this viewport (the 0.9 share cap trips first), so the
    // floor is covered by tests/region-split.test.mjs; here the 2000px upward drag must land the
    // stored share exactly on the 0.9 cap and both regions must stay visible.
    checks.push({
      name: `${scheme} region splitter clamps the share cap and keeps both regions visible`,
      ok:
        typeof extreme.after.stored === 'number' &&
        Math.abs(extreme.after.stored - 0.9) <= 1e-6 &&
        extreme.after.upperPx > 0 &&
        extreme.after.lowerPx > 0,
      detail: extreme
    })
    const resetPoint = await splitPoint()
    await page.mouse.dblclick(resetPoint.x, resetPoint.y)
    await page.waitForTimeout(120)
    const reset = await regionSplitStats(page)
    checks.push({
      name: `${scheme} region splitter double-click restores the default split`,
      ok: reset.stored === 0.25 && Math.abs(reset.lowerPx / (reset.upperPx + reset.lowerPx) - 0.25) <= 0.01,
      detail: reset
    })
    // Keyboard path: one ArrowUp grows the lower region by the fixed 16px step (the splitter moves
    // up with the key), ArrowDown undoes it.
    await page.evaluate(() => document.querySelector('.region-split').focus())
    const keyboardBefore = await regionSplitStats(page)
    await page.keyboard.press('ArrowUp')
    await page.waitForTimeout(120)
    const keyboardAfterUp = await regionSplitStats(page)
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(120)
    const keyboardAfterDown = await regionSplitStats(page)
    const keyboardTotal = keyboardBefore.upperPx + keyboardBefore.lowerPx
    checks.push({
      name: `${scheme} region splitter arrow keys step by the fixed pixel height`,
      ok:
        Math.abs(keyboardAfterUp.lowerPx - keyboardBefore.lowerPx - 16) <= 2 &&
        Math.abs(keyboardAfterUp.stored - (keyboardBefore.stored + 16 / keyboardTotal)) <= 0.005 &&
        Math.abs(keyboardAfterDown.lowerPx - keyboardBefore.lowerPx) <= 2 &&
        Math.abs(keyboardAfterDown.stored - keyboardBefore.stored) <= 0.005,
      detail: { before: keyboardBefore, afterUp: keyboardAfterUp, afterDown: keyboardAfterDown, keyboardTotal }
    })
    const settlePoint = await splitPoint()
    await page.mouse.dblclick(settlePoint.x, settlePoint.y)
    await page.waitForTimeout(120)
    const beforeReload = await dragSplit(-300)
    const restoreShare = beforeReload.after.stored
    // Reopen the panel with the persisted ratio: the seed init script must run before the frame
    // stub builds its in-memory storage map, so it is registered first.
    const restorePage = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 900, height: 1355 }, colorScheme: scheme })
    await restorePage.exposeFunction('__request', request)
    await restorePage.addInitScript(
      (seed) => {
        window.__seedStorage = seed
      },
      { 'layout.regionSplit': restoreShare, 'layout.colWidths': minimum.settled.saved }
    )
    await restorePage.addInitScript(frameStubScript())
    await serveArtifact(restorePage, scheme)
    await restorePage.waitForSelector('.table-row', { timeout: 15000 })
    const restoredWidth = await restorePage.locator('.table-row .graph-cell').first().evaluate(el => el.clientWidth)
    checkGraph('graph restores a persisted drag after reload', restoredWidth === 44, restoredWidth)
    const restored = await regionSplitStats(restorePage)
    checks.push({
      name: `${scheme} region split restores from the persisted ratio`,
      ok:
        restored !== null &&
        restored.stored === restoreShare &&
        Math.abs(restored.lowerPx / (restored.upperPx + restored.lowerPx) - restoreShare) <= 0.02,
      detail: { restoreShare, restored }
    })
    await checkConnectorPixels(restorePage, browser, scheme, checks, 2, outDir)
    await restorePage.close()
    const sample = await browser.newPage({ viewport: { width: 736, height: 820 }, colorScheme: scheme })
    await sample.exposeFunction('__request', (name, input) => name === 'wip.status' ? {
      files: [{ path: 'panel.css', staged: null, unstaged: 'M', stats: { unstaged: { add: 0, del: 0 } } }],
      summary: { add: 0, mod: 1, del: 0 },
      lineStats: { insertions: 0, deletions: 0 }
    } : request(name, input))
    await sample.addInitScript(frameStubScript('zh-CN'))
    await serveArtifact(sample, scheme)
    await sample.waitForSelector('.lower-region .file-counts', { timeout: 5000 })
    await checkSummary('zero lines', sample)
    const text = await sample.locator('.lower-region .region-head').textContent()
    checks.push({ name: `${scheme} modified file with zero line counts`, ok: text.includes('A 0 M 1 D 0+0-0'), detail: text })
    await sample.locator('.lower-region .region-head').screenshot({ path: join(outDir, `summary-${scheme}.png`) })
    await sample.close()
    // Either region collapsed hides the splitter entirely; expanding brings it back.
    await page.click('.upper-region .region-head button')
    await page.waitForFunction(() => document.querySelectorAll('.region-split').length === 0, undefined, { timeout: 5000 })
    const upperHidden = await page.evaluate(() => document.querySelectorAll('.region-split').length)
    const collapsedBranch = await page.evaluate(() => ({
      split: document.querySelectorAll('.region-split').length,
      cluster: document.querySelectorAll('.upper-region .region-branch').length,
      name: document.querySelector('.upper-region .region-branch-name')?.textContent ?? null
    }))
    checks.push({
      name: `${scheme} header branch stays visible while the upper region is collapsed`,
      ok: collapsedBranch.split === 0 && collapsedBranch.cluster === 1 && collapsedBranch.name === 'main',
      detail: collapsedBranch
    })
    await page.click('.upper-region .region-head button')
    await page.waitForFunction(() => document.querySelectorAll('.region-split').length === 1, undefined, { timeout: 5000 })
    const upperShown = await page.evaluate(() => document.querySelectorAll('.region-split').length)
    await page.click('.lower-region .region-head button')
    await page.waitForFunction(() => document.querySelectorAll('.region-split').length === 0, undefined, { timeout: 5000 })
    const lowerHidden = await page.evaluate(() => document.querySelectorAll('.region-split').length)
    await page.click('.lower-region .region-head button')
    await page.waitForFunction(() => document.querySelectorAll('.region-split').length === 1, undefined, { timeout: 5000 })
    const lowerShown = await page.evaluate(() => document.querySelectorAll('.region-split').length)
    checks.push({
      name: `${scheme} region splitter hides while either region is collapsed`,
      ok: upperHidden === 0 && upperShown === 1 && lowerHidden === 0 && lowerShown === 1,
      detail: { upperHidden, upperShown, lowerHidden, lowerShown }
    })
    checks.push({ name: `${scheme} panel console`, ok: consoleErrors.length === 0, detail: consoleErrors })
    results.push({ scheme, out, templateBefore, templateAfter, templateDragged, templateReset, templateFitted, menuCopy, menuClosedByEscape, shownColumns, hiddenColumns, ...stats, consoleErrors })
    await page.close()
    await checkPagedMainline(browser, pagedFixture, scheme, checks, outDir)
  }
  // Branch-badge switch flow (DP-20261221-03): its own clean fixture per scheme keeps the shared
  // dirty fixture and its existing checks untouched.
  for (const scheme of ['dark', 'light']) {
    const switchFixture = await makeSwitchFixture()
    try {
      await checkSwitchBranchFlow(browser, switchFixture, scheme, checks, outDir)
    } finally {
      await rm(switchFixture.dir, { recursive: true, force: true })
    }
  }
  await browser.close()
  // Scrollbar checks (DP-20261202-02, TC-002): a dedicated instance without Playwright's default
  // `--hide-scrollbars`, because the classic slot must take layout space to be measurable. The
  // short viewport forces the upper body to overflow. Pointer hover is forced through CDP: headless
  // Chromium does not repaint a scrollbar from a synthetic mouse move.
  const scrollbarBrowser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    headless: true,
    ignoreDefaultArgs: ['--hide-scrollbars']
  })
  try {
    const decodePage = await scrollbarBrowser.newPage()
    for (const scheme of ['dark', 'light']) {
      const page = await scrollbarBrowser.newPage({ viewport: { width: 520, height: 300 }, colorScheme: scheme })
      await page.exposeFunction('__request', request)
      await page.addInitScript(frameStubScript())
      const consoleErrors = []
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text())
      })
      page.on('pageerror', (error) => consoleErrors.push(String(error)))
      await serveArtifact(page, scheme)
      await page.waitForSelector('.table-row', { timeout: 15000 })
      await page.locator('.message-cell', { hasText: 'Tagged release commit' }).waitFor({ timeout: 5000 })
      // Park the pointer on the page padding before anything else: the resting screenshot must be
      // taken before any pointer interaction over the scroll body, otherwise a hover paint left by
      // an earlier gesture sticks (headless Chromium only repaints the scrollbar on forced state).
      await page.mouse.move(1, 1)
      await page.waitForTimeout(100)
      const slot = await page.evaluate(() => {
        const body = document.querySelector('.upper-body')
        const rect = body.getBoundingClientRect()
        const width = body.offsetWidth - body.clientWidth
        return {
          width,
          horizontal: { x: rect.left + 3, y: rect.top + body.clientHeight + 1, width: body.clientWidth - 6, height: 8 },
          height: body.offsetHeight - body.clientHeight,
          overflows: body.scrollHeight > body.clientHeight,
          // Sample the slot's inner pixels, away from the scroll body's edges.
          x: rect.right - width + 1,
          y: rect.top + 2,
          regionWidth: Math.max(1, width - 2),
          regionHeight: Math.max(1, rect.height - 4)
        }
      })
      const region = { x: slot.x, y: slot.y, width: slot.regionWidth, height: slot.regionHeight }
      // The thumb moves toward the light end on the dark scheme and toward the dark end on the
      // light one, so each scheme samples the extreme its thumb paints toward.
      const direction = scheme === 'dark' ? 'max' : 'min'
      const awayShot = await page.screenshot({ path: join(outDir, `scrollbar-${scheme}-away.png`) })
      const awayPeak = await extremeChannel(decodePage, awayShot, region, direction)
      const backgroundPeak = await extremeChannel(decodePage, awayShot, { x: 1, y: 1, width: 4, height: 4 }, direction)
      checks.push({
        name: `${scheme} scrollbar slot is 10px wide and overflows`,
        ok: slot.width === 10 && slot.overflows,
        detail: slot
      })
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('DOM.enable')
      await cdp.send('CSS.enable')
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 })
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.upper-body' })
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] })
      await page.waitForTimeout(150)
      const hoverShot = await page.screenshot({ path: join(outDir, `scrollbar-${scheme}-hover.png`) })
      const hoverPeak = await extremeChannel(decodePage, hoverShot, region, direction)
      checks.push({
        name: `${scheme} scrollbar thumb shows on hover only`,
        ok: Math.abs(awayPeak - backgroundPeak) <= 8 && Math.abs(hoverPeak - awayPeak) >= 20,
        detail: { slotWidth: slot.width, awayPeak, hoverPeak, backgroundPeak, consoleErrors }
      })
      const awayX = await extremeChannel(decodePage, awayShot, slot.horizontal, direction)
      const hoverX = await extremeChannel(decodePage, hoverShot, slot.horizontal, direction)
      checks.push({
        name: `${scheme} 横向滑块只在悬停时显示`,
        ok: slot.height === 10 && Math.abs(awayX - backgroundPeak) <= 8 && Math.abs(hoverX - awayX) >= 20,
        detail: { height: slot.height, awayX, hoverX, backgroundPeak }
      })
      await checkColumnLayout(page, scrollbarBrowser, request, scheme, checks, outDir)
      await page.close()
    }
    await decodePage.close()
  } finally {
    await scrollbarBrowser.close()
  }
  console.log(JSON.stringify({ fixture, checks, results }, null, 2))
  const failed = checks.filter((check) => !check.ok)
  if (failed.length > 0) {
    throw new Error(`visual smoke checks failed: ${failed.map((check) => check.name).join(', ')}`)
  }
} finally {
  await rm(fixture, { recursive: true, force: true })
}
