// CMP-001a SearchSelect: the searchable picker behind the branch and repository dropdowns. The
// trigger button opens a viewport-clamped panel with a filter input and the matching option list
// (the pure option-filter module), so both toolbar pickers share one implementation. Keyboard:
// ArrowUp/Down cycle the active option, Enter picks it (or the first match when none is active),
// Escape or a pointer press outside closes the panel.
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { filterOptions } from '../logic/option-filter.mjs'

/** One picker option: the callback value and the label the trigger and list show. */
export interface SearchSelectOption {
  value: string
  label: string
}

/** SearchSelect props. */
export interface SearchSelectProps {
  icon: LucideIcon
  /** Accessible name of the trigger and the option list (the toolbar field label). */
  ariaLabel: string
  /** Current value; null while no selection exists (repository picker before the first load). */
  value: string | null
  /** Options in render order (already localized). */
  options: SearchSelectOption[]
  disabled: boolean
  /** Filter input placeholder and the empty-result copy. */
  labels: { placeholder: string; noMatch: string }
  /** Extra root class: the toolbar pickers carry their fixed width through it. */
  className?: string
  onChange: (value: string) => void
}

/** Fixed panel box: left/top/width/max-height clamped inside the viewport. */
interface PanelBox {
  left: number
  top: number
  width: number
  maxHeight: number
}

/**
 * Searchable single-choice picker: trigger button plus a fixed dropdown panel with a filter input
 * and a keyboard-navigable option list.
 */
export function SearchSelect(props: SearchSelectProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  /** Index into the filtered list; -1 means no active option (Enter then takes the first match). */
  const [activeIndex, setActiveIndex] = useState(-1)
  const [box, setBox] = useState<PanelBox | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const filtered = filterOptions(props.options, query)
  /** Current value label: the matching option's label, else the raw value (a deleted branch). */
  const currentLabel = props.options.find((option) => option.value === props.value)?.label ?? props.value ?? ''

  // Place the panel under the trigger, inside the viewport, and focus the filter input on open.
  useLayoutEffect(() => {
    if (!open) {
      return
    }
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect === undefined) {
      return
    }
    const margin = 8
    const width = Math.min(Math.max(rect.width, 200), window.innerWidth - margin * 2)
    const left = Math.min(Math.max(rect.left, margin), window.innerWidth - width - margin)
    const top = Math.min(rect.bottom + 4, window.innerHeight - 200)
    setBox({ left, top, width, maxHeight: Math.max(120, window.innerHeight - top - margin) })
    inputRef.current?.focus()
  }, [open])

  // An outside pointer press closes the panel without selecting; Escape closes it from anywhere.
  useEffect(() => {
    if (!open) {
      return
    }
    /** Pointer press: a target outside the picker closes the panel. */
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    /** Escape: close the picker (the page keeps its other shortcuts). */
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  /** Open the panel with a clean query and no active option (Enter then takes the first match). */
  function openPanel(): void {
    setQuery('')
    setActiveIndex(-1)
    setOpen(true)
  }

  /** Commit one option through the caller's value callback; a repeat press just closes. */
  function choose(option: SearchSelectOption | undefined): void {
    if (option === undefined) {
      return
    }
    setOpen(false)
    if (option.value !== props.value) {
      props.onChange(option.value)
    }
  }

  /** Filter input change: the filtered list restarts with no active option. */
  function onQueryChange(value: string): void {
    setQuery(value)
    setActiveIndex(-1)
  }

  /** List keyboard: ArrowUp/Down cycle, Enter takes the active (or first) option. */
  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (filtered.length === 0) {
        return
      }
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) => {
        const next = current + step
        if (next < 0) {
          return filtered.length - 1
        }
        return next % filtered.length
      })
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      choose(filtered[activeIndex] ?? filtered[0])
    }
  }

  return (
    <div className={props.className === undefined ? 'search-select' : `search-select ${props.className}`} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="search-select-trigger"
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={props.disabled || props.options.length === 0}
        onClick={() => (open ? setOpen(false) : openPanel())}
      >
        <props.icon />
        <span className="search-select-value">{currentLabel}</span>
        <ChevronDown className="search-select-caret" />
      </button>
      {open ? (
        <div
          className="search-select-panel"
          style={box === null ? undefined : { left: box.left, top: box.top, width: box.width, maxHeight: box.maxHeight }}
        >
          <input
            ref={inputRef}
            type="search"
            className="search-select-input"
            aria-label={props.labels.placeholder}
            placeholder={props.labels.placeholder}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={onInputKeyDown}
          />
          <div className="search-select-list" role="listbox" aria-label={props.ariaLabel}>
            {filtered.length === 0 ? (
              <span className="search-select-empty">{props.labels.noMatch}</span>
            ) : (
              filtered.map((option, index) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === props.value}
                  className={index === activeIndex ? 'search-select-option active' : 'search-select-option'}
                  data-value={option.value}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(option)}
                >
                  {option.label}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
