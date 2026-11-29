// React binding for the panel store: one mutable state, a dispatch that runs the pure reducer, and
// useSyncExternalStore so a dispatch re-renders only when the reducer returned a new object.
import { useSyncExternalStore } from 'react'
import { initialPanelState, reduce } from '../state/store.mjs'
import type { PanelAction, PanelState } from '../state/store.mjs'

/** Store shape shared by the view components. */
export interface PanelStore {
  getState(): PanelState
  dispatch(action: PanelAction): void
  subscribe(listener: () => void): () => void
  reset(state: PanelState): void
}

/**
 * Create the panel store.
 * @param persisted restored layout fields
 */
export function createStore(persisted?: Partial<PanelState>): PanelStore {
  let state = initialPanelState(persisted)
  const listeners = new Set<() => void>()
  return {
    getState: () => state,
    dispatch(action: PanelAction) {
      const next = reduce(state, action)
      if (next !== state) {
        state = next
        for (const listener of listeners) {
          listener()
        }
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Replace the whole state (startup restore, before the first dispatch). */
    reset(next: PanelState) {
      state = next
    }
  }
}

/**
 * Read the current panel state inside a component (re-renders on dispatch).
 * @param store panel store
 */
export function usePanelState(store: PanelStore): PanelState {
  return useSyncExternalStore(store.subscribe, store.getState)
}
