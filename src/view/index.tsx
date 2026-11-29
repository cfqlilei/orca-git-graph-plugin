// Panel entry for the html carrier (build id P0). Renders a small SVG lane probe so the capture
// proves three things at once: React mounts inside the frame, inline SVG paints with solid colors,
// and the frame API (window.orca) is reachable from bundled code. Replaced by the real view tree
// in P4; the template shape (root div + inlined bundle) stays.
import { createRoot } from 'react-dom/client'
import { LaneProbe } from './LaneProbe'

declare const orca: {
  api: { major: number; minor: number }
  host: { has(name: string): boolean }
}

const root = document.getElementById('root')
if (root === null) {
  throw new Error('panel root missing')
}

const hasHost = typeof orca !== 'undefined' && orca.host.has('plugin.request')

createRoot(root).render(<LaneProbe hostReachable={hasHost} api={typeof orca === 'undefined' ? null : orca.api} />)
