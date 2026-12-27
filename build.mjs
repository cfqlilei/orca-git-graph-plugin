// Build step for the html panel: bundles src/view/index.tsx (React included) and inlines the
// result into a single self-contained panel.html. The browser client serves panels with
// `default-src 'none'`, so the artifact must reference no external, relative or data-external
// resource; the desktop guest allows the same inlined shape.
// Usage: node build.mjs
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const { version } = JSON.parse(readFileSync(join(root, 'orca-plugin.json'), 'utf8'))
if (typeof version !== 'string' || !version.trim()) throw new Error('Missing plugin version')
const commit = execFileSync('git', ['--git-dir=.git', 'rev-parse', '--short=10', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const builtAt = new Date().toISOString()

/** Build id written into the artifact so a stale checkout is detectable in review. */
const buildId = process.env.BUILD_ID ?? builtAt

const result = await build({
  entryPoints: [join(root, 'src', 'view', 'index.tsx')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome120', 'safari17'],
  minify: true,
  legalComments: 'none',
  define: {
    'process.env.NODE_ENV': '"production"',
    __PLUGIN_BUILD__: JSON.stringify({ version, commit, builtAt })
  },
  // The repo tsconfig points jsxImportSource at the host's `orca` module (components panels);
  // an html panel ships its own runtime, so the build pins React's automatic runtime instead.
  tsconfigRaw: { compilerOptions: { jsx: 'react-jsx', jsxImportSource: 'react' } },
  // An output directory is required to name the CSS chunk; `write: false` keeps it in memory.
  outdir: join(root, '.tmp-build'),
  write: false,
  logLevel: 'warning'
})

// Split the bundle outputs: one JS chunk, one CSS chunk (esbuild emits the CSS file alongside).
let js = ''
let css = ''
for (const output of result.outputFiles) {
  // `write: false` keeps every chunk in memory, so the text comes from the build result.
  if (output.path.endsWith('.css')) {
    css += output.text
  } else {
    js += output.text
  }
}

const template = readFileSync(join(root, 'src', 'view', 'panel.template.html'), 'utf8')
const html = template
  .replace('/*__PANEL_CSS__*/', () => css)
  .replace('/*__PANEL_JS__*/', () => js)
  .replace('__PANEL_BUILD_ID__', () => buildId)

writeFileSync(join(root, 'panel.html'), html)
console.log(`panel.html written: ${Buffer.byteLength(html)} bytes (build ${buildId})`)
