import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const { chromium } = createRequire(join(root, '../orca/package.json'))('playwright')

export async function openPicker(loadPage, verify) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: root,
      loader: 'tsx',
      contents: `
        import { createRoot } from 'react-dom/client'
        import { useState } from 'react'
        import { GitBranch } from 'lucide-react'
        import { SearchSelect } from './src/view/SearchSelect'
        function Fixture() {
          const [value, select] = useState(null)
          return <SearchSelect icon={GitBranch} ariaLabel="选择" disabled={false} className="repo-picker"
            value={value} valueLabel={value ?? '选择'} onChange={select} loadPage={window.readPage}
            labels={{placeholder: '搜索', noMatch: '无结果'}} />
        }
        createRoot(document.querySelector('.toolbar')).render(<Fixture />)
      `
    },
    jsx: 'automatic', bundle: true, write: false
  })
  const browser = await chromium.launch({ headless: true, executablePath: join(process.env.HOME, 'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing') })
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 320 } })
    page.setDefaultTimeout(6000)
    await page.exposeFunction('readPage', loadPage)
    await page.setContent('<div class="toolbar"></div>')
    await page.addStyleTag({ content: await readFile(join(root, 'src/view/panel.css'), 'utf8') })
    await page.addStyleTag({ content: `:root {
      --orca-foreground: #f0f0f0; --orca-card: #171717; --orca-popover: #171717;
      --orca-primary: #e5e5e5; --orca-muted: #262626; --orca-muted-foreground: #acacac;
      --orca-input: rgb(255 255 255 / 0.15); --orca-accent: #404040;
      --orca-border: rgb(255 255 255 / 0.07); --orca-ring: #737373;
    }` })
    await page.addScriptTag({ content: outputFiles[0].text })
    await page.locator('.search-select-trigger').click()
    await page.locator('[role=option]').first().waitFor()
    await verify(page)
  } finally {
    await browser.close()
  }
}

async function geometry(page) {
  const { count, height, line, viewport, indices, offsets } = await page.getByRole('listbox').evaluate(list => {
    const rows = [...list.querySelectorAll('[role=option]')]
    return {
      count: rows.length,
      height: rows[0].offsetHeight,
      line: parseFloat(getComputedStyle(rows[0]).lineHeight),
      viewport: list.clientHeight,
      indices: rows.map(row => Number(row.getAttribute('aria-posinset'))),
      offsets: rows.map(row => row.getBoundingClientRect().top)
    }
  })
  assert.ok(height >= line)
  for (let i = 1; i < count; i++) {
    assert.equal(indices[i], indices[i - 1] + 1)
    assert.equal(offsets[i] - offsets[i - 1], height)
  }
  return { count, height, size: Math.ceil(viewport / height) }
}

async function verifyPicker(total) {
  const rows = Array.from({ length: total }, (_, i) => ({ value: String(i), label: '很长的名称/'.repeat(8) + i }))
  const requests = []
  let release
  const delayed = new Promise(resolve => { release = resolve })
  let started
  const pending = new Promise(resolve => { started = resolve })
  await openPicker(async request => {
    requests.push(request)
    const { selected, query, limit } = request
    if (query === '慢') {
      started()
      await delayed
    }
    const matches = rows.filter(row => row.label.includes(query))
    const offset = selected === undefined ? request.offset : Math.max(0, Number(selected) - Math.floor(limit / 3))
    return { items: matches.slice(offset, offset + limit), total: matches.length, offset, revision: 'v1' }
  }, async page => {
    const list = page.getByRole('listbox')
    const input = page.getByRole('searchbox')
    const trigger = page.locator('.search-select-trigger')
    const option = index => page.locator('[data-value="' + index + '"]')
    const { count, size, height } = await geometry(page)
    assert.equal(count, size * 3)
    assert.equal(requests[0].limit, size * 3)
    const mid = Math.floor(total / 2)
    await list.evaluate((el, top) => { el.scrollTop = top }, mid * height)
    await option(mid + 3 * size - 1).waitFor()
    assert.equal((await geometry(page)).count, size * 5)
    await option(mid).click()
    assert.equal(await trigger.innerText(), String(mid))
    await trigger.click()
    await page.waitForFunction(i => {
      const row = document.querySelector('[aria-selected=true]')
      const list = document.querySelector('[role=listbox]')
      if (row?.dataset.value !== String(i)) return false
      const rect = row.getBoundingClientRect()
      const box = list.getBoundingClientRect()
      return rect.top >= box.top && rect.bottom <= box.bottom
    }, mid)
    await list.evaluate(el => { el.scrollTop = el.scrollHeight })
    await option(total - 1).waitFor()
    assert.ok((await geometry(page)).count <= size * 3 + 1)
    await list.evaluate(el => { el.scrollTop = 0 })
    await option(0).waitFor()
    await page.setViewportSize({ width: 500, height: 460 })
    await option(size * 3 + 1).waitFor()
    const enlarged = await geometry(page)
    assert.ok(enlarged.size > size)
    assert.equal(enlarged.count, enlarged.size * 3)
    await input.fill('慢')
    await pending
    await input.fill(String(total - 1))
    await option(total - 1).waitFor()
    release()
    await page.waitForFunction(() => document.querySelectorAll('[role=option]').length === 1)
    assert.equal(await option(total - 1).getAttribute('aria-setsize'), '1')
    await input.fill('')
    await option(mid).waitFor()
    await input.fill('名称/')
    await option(0).waitFor()
    await input.press('ArrowUp')
    await input.press('Enter')
    await list.waitFor({ state: 'hidden' })
    assert.equal(await trigger.innerText(), String(total - 1))
    console.log({ total, size, count, enlarged, requests: requests.length })
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const total of [111, 1000]) await verifyPicker(total)
}
