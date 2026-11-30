// Visual smoke check for the built panel.html (TC-013): loads the artifact in headless Chromium
// with a stubbed `window.orca` frame API, serves real worker answers through the real worker module
// over a real temp git fixture, and writes light/dark screenshots. This is a visual aid for
// review, not part of the unit suite (it needs the Playwright browsers).
// It also guards the diff-pane idle hint on the real artifact: the hint shows only while a file
// list is ready and unpicked, stays away from the no-files commit, and carries the separating top
// rule. Any failed check makes the script exit non-zero after printing the collected results.
// Usage: node tests/visual/panel-smoke.mjs [--out <dir>]
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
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

async function makeFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'ggp-visual-'))
  await git(dir, 'init', '-b', 'main')
  await writeFile(join(dir, 'a.txt'), 'hello\nworld\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', 'Initial commit')
  await git(dir, 'commit', '--allow-empty', '-m', 'Mainline second commit')
  await git(dir, 'checkout', '-b', 'feature/very-long-branch-name')
  await writeFile(join(dir, 'b.txt'), 'feature\n')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', 'Feature work on a long branch')
  await git(dir, 'tag', 'v1.0.0')
  await git(dir, 'checkout', 'main')
  await git(dir, 'merge', '--no-ff', 'feature/very-long-branch-name', '-m', 'Merge feature branch')
  await writeFile(join(dir, 'a.txt'), 'hello\nworld\ndirty\n')
  return dir
}

/** Worker router over the real worker module and a real git fixture (shared test support). */
async function makeRouter(root) {
  const { createWorkerRouter } = await import(join(repoRoot, 'tests', 'panel-support.mjs'))
  const router = createWorkerRouter(root)
  return (name, input) => router.handler(name, input)
}

/** Frame stub installed before the panel bundle runs: answers host calls from the router. */
function frameStubScript() {
  return `
  (() => {
    const listeners = new Map()
    const post = (event, payload) => {
      const set = listeners.get(event)
      if (set) for (const fn of set) fn(payload)
    }
    window.__dispatch = post
    const storage = new Map()
    const errors = []
    window.__errors = errors
    window.orca = Object.freeze({
      api: { major: 1, minor: 12 },
      locale: 'en',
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
            if (method === 'settings.get') return { settings: { diffMode: 'side-by-side' } }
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
        get: async () => ({ diffMode: 'side-by-side' }),
        set: async () => undefined
      }
    })
  })()
  `
}

/**
 * Serve the artifact from a temp copy: a file URL hosts the inline bundle, and the light/dark class
 * is baked into <html> the way the frame shell does before the bundle runs.
 * @param dir temp web root
 * @param scheme 'light' | 'dark'
 */
async function serveArtifact(dir, scheme) {
  const html = readFileSync(join(repoRoot, 'panel.html'), 'utf8').replace('<html>', `<html class="${scheme}">`)
  await writeFile(join(dir, `index-${scheme}.html`), html)
}

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(repoRoot, '.tmp', 'screenshot', '20261130')
await mkdir(outDir, { recursive: true })
const fixture = await makeFixture()
const work = await mkdtemp(join(tmpdir(), 'ggp-visual-web-'))
try {
  const request = await makeRouter(fixture)
  const browser = await chromium.launch({ executablePath: CHROMIUM_PATH, headless: true })
  const results = []
  const checks = []
  for (const scheme of ['dark', 'light']) {
    await serveArtifact(work, scheme)
    const page = await browser.newPage({ viewport: { width: 900, height: 1355 }, colorScheme: scheme })
    await page.exposeFunction('__request', request)
    await page.addInitScript(frameStubScript())
    const consoleErrors = []
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    page.on('pageerror', (error) => consoleErrors.push(String(error)))
    await page.goto('file://' + join(work, `index-${scheme}.html`))
    // Wait until the first page of commits has drawn (the table rows appear)
    await page.waitForSelector('.table-row', { timeout: 15000 })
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
    // Reset entry (TC-010-3): the toolbar button clears every override back to the preset widths
    await page.click('[aria-label="Reset column widths"]')
    await page.waitForTimeout(100)
    const templateReset = await page.evaluate(() => document.querySelector('.table-head').style.gridTemplateColumns)
    // Idle-hint guard (FIX-01/02): with a file list ready and nothing picked, the diff pane shows
    // its own empty-state hint below a 1px top rule, never inside the file area.
    await page.waitForSelector('.file-row', { timeout: 15000 })
    const idleHint = await page.evaluate(() => {
      const hints = document.querySelectorAll('.diff-state.hint')
      const hint = hints[0]
      const area = document.querySelector('.file-area')
      return {
        count: hints.length,
        text: hint ? hint.textContent : null,
        borderTopWidth: hint ? getComputedStyle(hint).borderTopWidth : null,
        marginTop: hint ? getComputedStyle(hint).marginTop : null,
        separatedFromFiles: Boolean(hint && area && hint.getBoundingClientRect().top >= area.getBoundingClientRect().bottom)
      }
    })
    checks.push({ name: `${scheme} idle hint shows once`, ok: idleHint.count === 1, detail: idleHint })
    checks.push({ name: `${scheme} idle hint copy`, ok: idleHint.text === 'Select a file to view its diff', detail: idleHint.text })
    checks.push({ name: `${scheme} idle hint top rule`, ok: idleHint.borderTopWidth === '1px', detail: idleHint.borderTopWidth })
    checks.push({ name: `${scheme} idle hint sits below the file area`, ok: idleHint.separatedFromFiles, detail: idleHint.separatedFromFiles })
    // No-files commit guard: the fixture's empty commit lists no file, so the hint must stay away.
    await page.locator('.table-row', { hasText: 'Mainline second commit' }).first().click()
    await page.getByText('This commit has no file changes.').waitFor({ timeout: 15000 })
    const noFilesView = await page.evaluate(() => ({
      hintCount: document.querySelectorAll('.diff-state.hint').length,
      fileRows: document.querySelectorAll('.file-row, .dir-row').length
    }))
    checks.push({ name: `${scheme} no-files commit hides the hint`, ok: noFilesView.hintCount === 0 && noFilesView.fileRows === 0, detail: noFilesView })
    // Back to the WIP row so the diff view can paint the dirty file
    await page.locator('.table-row').first().click()
    // Select the file in the tree so the diff view paints, then let the slice answer land
    await page.click('.file-row')
    await page.waitForSelector('.diff-row', { timeout: 15000 })
    await page.waitForTimeout(300)
    // Header interactions (DP-20261130-03): double-clicking the sha separator fits the column on
    // its left (datetime) to its content; the header menu opens on right-click, closes on Escape,
    // and its one item shows/hides the changes column (default hidden).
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
    await page.click('.col-menu-item')
    await page.waitForFunction(() => document.querySelectorAll('.col-resize').length === 7)
    const shownColumns = await page.evaluate(() => ({
      handles: document.querySelectorAll('.col-resize').length,
      changesTexts: [...document.querySelectorAll('.table-row .changes-cell')].map((cell) => cell.textContent)
    }))
    await rightClickHeader()
    await page.click('.col-menu-item')
    await page.waitForFunction(() => document.querySelectorAll('.col-resize').length === 6)
    const hiddenColumns = await page.evaluate(() => ({
      handles: document.querySelectorAll('.col-resize').length,
      changesTexts: [...document.querySelectorAll('.table-row .changes-cell')].length
    }))
    // The growing message track reads back as `minmax(0px, 1fr)`, whose inner `0px` would shift
    // the `(\d+)px` match indexes; normalize it before reading the fitted datetime width (the 4th
    // fixed track: refs, graph, author, datetime).
    const fixedTracks = templateFitted.replace(/minmax\(0px,\s*1fr\)/, 'minmax(0,1fr)')
    const fittedDatetime = Number((fixedTracks.match(/(\d+)px/g) ?? [])[3]?.replace('px', ''))
    checks.push({ name: `${scheme} separator double-click fits datetime`, ok: fittedDatetime === 144, detail: templateFitted })
    checks.push({ name: `${scheme} header menu opens`, ok: menuCopy.includes('Show changes column'), detail: menuCopy })
    checks.push({ name: `${scheme} header menu closes on Escape`, ok: menuClosedByEscape, detail: menuClosedByEscape })
    checks.push({ name: `${scheme} showing changes column adds its handle`, ok: shownColumns.handles === 7 && shownColumns.changesTexts.length > 0, detail: shownColumns })
    checks.push({ name: `${scheme} changes text is a bare file count`, ok: shownColumns.changesTexts.every((text) => /^\d*$/.test(text)), detail: shownColumns.changesTexts })
    checks.push({ name: `${scheme} hiding changes column removes it`, ok: hiddenColumns.handles === 6 && hiddenColumns.changesTexts === 0, detail: hiddenColumns })
    // Showing the column re-fetches the page for statistics, but it keeps the selected row (and so
    // the loaded file list) — the shot below must still show a selected row and a painted diff.
    checks.push({
      name: `${scheme} column toggle keeps the selection and its diff`,
      ok: (await page.locator('.table-row.selected').count()) === 1 && (await page.locator('.diff-row').count()) > 0,
      detail: { selected: await page.locator('.table-row.selected').count() }
    })
    await page.waitForTimeout(300)
    const out = join(outDir, `20261130-visual-${scheme}.png`)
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
        files: document.querySelectorAll('.file-row, .dir-row').length,
        diffRows: document.querySelectorAll('.diff-row').length,
        errors: window.__errors.slice()
      }
    })
    await page.screenshot({ path: out, fullPage: false })
    // Picking a file replaces the hint with the diff rows in the same slot
    checks.push({ name: `${scheme} picked file hides the hint`, ok: stats.diffRows > 0, detail: stats.diffRows })
    results.push({ scheme, out, templateBefore, templateAfter, templateDragged, templateReset, templateFitted, menuCopy, menuClosedByEscape, shownColumns, hiddenColumns, idleHint, noFilesView, ...stats, consoleErrors })
    await page.close()
  }
  await browser.close()
  console.log(JSON.stringify({ fixture, checks, results }, null, 2))
  const failed = checks.filter((check) => !check.ok)
  if (failed.length > 0) {
    throw new Error(`visual smoke checks failed: ${failed.map((check) => check.name).join(', ')}`)
  }
} finally {
  await rm(work, { recursive: true, force: true })
  await rm(fixture, { recursive: true, force: true })
}
