// Panel entry for the html carrier: mounts the real view tree on the inlined bundle. Boot order:
// frame API present → restore the persisted layout → build the store/controller → subscribe to the
// host events → first load. The frame shell defines `window.orca` before this script runs (F-015),
// so no runtime import of the host API is needed.
import { createRoot } from 'react-dom/client'
import './panel.css'
import { createApi } from '../host/api.mjs'
import { createController } from './controller.mjs'
import { createStore, usePanelState } from './store'
import { App } from './App'
import { stringsFor } from '../i18n.mjs'

declare const orca: {
  api: { major: number; minor: number }
  locale?: string
  host: { has(name: string): boolean }
  on(event: string, handler: (payload: never) => void): { dispose(): void }
  call(method: string, params?: Record<string, unknown>): Promise<never>
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> }
  settings: { get(): Promise<Record<string, unknown>>; set(key: string, value: unknown): Promise<void> }
}

const root = document.getElementById('root')
if (root === null) {
  throw new Error('panel root missing')
}

/** Frame API adapter (window.orca is injected by the shell before this bundle runs). The frame's
 *  own storage/settings facades are bound wrappers, so they ride as-is instead of host.call. */
const api = createApi({
  host: orca.host,
  on: (event: string, handler: (payload: never) => void) => orca.on(event, handler),
  locale: orca.locale,
  storage: orca.storage,
  settings: orca.settings
} as never)
/** Current color scheme from the html class the shell keeps in sync. */
const schemeOf = (): 'light' | 'dark' => (document.documentElement.classList.contains('light') ? 'light' : 'dark')
const store = createStore({ theme: schemeOf() })
const controller = createController({
  api,
  getState: store.getState,
  dispatch: store.dispatch,
  locale: () => orca.locale ?? 'en'
})

/** Mounted root: one state snapshot per render (dispatch re-renders through useSyncExternalStore). */
function Root() {
  const state = usePanelState(store)
  return <App key={state.bot ? state.workspaceId : null} state={state} controller={controller} locale={orca.locale ?? 'en'} />
}

/** Boot: restore the persisted layout, wire the host events, then load the first page. */
async function boot(): Promise<void> {
  try {
    const restored = await controller.restoreLayout()
    store.dispatch({ type: 'restore', restored })
  } catch (error) {
    store.dispatch({ type: 'prefWarning', message: error instanceof Error ? error.message : String(error) })
  }
  api.onGitChanged((payload) => controller.onGitChanged(payload))
  api.onTheme((payload) => {
    document.documentElement.classList.toggle('light', payload.colorScheme === 'light')
    document.documentElement.classList.toggle('dark', payload.colorScheme !== 'light')
    controller.setTheme(payload.colorScheme)
  })
  createRoot(root as HTMLElement).render(<Root />)
  // Subscribe to workspace switches only after the first load settles: the host replays the
  // current context on subscribe, which then carries the signature just loaded and costs no
  // request; a focus change during the first load still triggers one follow-up load (latest wins).
  void controller.loadAll().finally(() => {
    api.onWorkspaceChanged((payload) => controller.onWorkspaceChanged(payload))
  })
  window.addEventListener('beforeunload', () => controller.dispose())
  // The host UI language at boot (a locale change applies on the next panel open)
  document.title = stringsFor(orca.locale).ui.panelTitle
}

void boot()
