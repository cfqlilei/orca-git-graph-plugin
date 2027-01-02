import type { PickerRequest } from './controller.mjs'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { mergeWindow, missingRange, nextIndex, pickerTop, pickerWindow, type PickerWindow } from '../logic/picker-window.mjs'

/** One picker option: the callback value and the label the trigger and list show. */
export interface SearchSelectOption {
  value: string
  label: string
  title?: string
  badges?: string[]
  repo?: import('../protocol').RepoInfo
  workspaceId?: string
  header?: boolean
}

/** SearchSelect props. */
export interface SearchSelectProps {
  icon: LucideIcon
  /** Accessible name of the trigger and the option list (the toolbar field label). */
  ariaLabel: string
  /** Current value; null while no selection exists (repository picker before the first load). */
  value: string | null
  valueLabel: string
  valueBadges?: string[]
  loadPage: (request: PickerRequest) =>
    Promise<{ headers?: number[]; items: SearchSelectOption[]; total: number; offset: number; revision: string }>
  disabled: boolean
  /** Filter input placeholder and the empty-result copy. */
  labels: { placeholder: string; noMatch: string }
  className?: string
  onChange: (value: string, option: SearchSelectOption) => void
}

function PickerLabel({ label, badges }: Pick<SearchSelectOption, 'label' | 'badges'>) {
  return (
    <>
      <span className="search-select-value">{label}</span>
      {badges?.map(text => <span key={text} className="search-select-badge">{text}</span>)}
    </>
  )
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
  const listRef = useRef<HTMLDivElement>(null)
  const loader = useRef(props.loadPage)
  const [data, setData] = useState<PickerWindow<SearchSelectOption> | null>(null)
  const [error, setError] = useState('')
  const [rowHeight, setRowHeight] = useState(24)
  const initialTop = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (listRef.current && initialTop.current !== null) {
      listRef.current.scrollTop = initialTop.current
      initialTop.current = null
    }
  }, [data])
  const pendingEnter = useRef<number | null>(null)
  useLayoutEffect(() => { loader.current = props.loadPage })

  useLayoutEffect(() => {
    const trigger = triggerRef.current
    if (!open || !trigger) return
    const measure = () => {
      const rect = trigger.getBoundingClientRect()
      const margin = 8
      const width = Math.min(Math.max(rect.width, 200), window.innerWidth - margin * 2)
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
      const top = Math.max(margin, Math.min(rect.bottom + 4, window.innerHeight - 200))
      setBox({ left, top, width, maxHeight: window.innerHeight - top - margin })
    }
    measure()
    inputRef.current?.focus()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open])

  useLayoutEffect(() => {
    const list = listRef.current
    const input = inputRef.current
    if (!open || !list || !input) return
    let disposed = false
    let loading = false
    let cache: PickerWindow<SearchSelectOption> | null = null
    let frame = 0
    const style = getComputedStyle(input)
    const rowSize = style.getPropertyValue('--picker-row-height')
    const itemHeight = rowSize ? parseFloat(rowSize) : Math.ceil(parseFloat(style.lineHeight)) + 6
    setRowHeight(itemHeight)
    setData(null)
    setError('')
    pendingEnter.current = null
    initialTop.current = null
    list.scrollTop = 0

    const height = () => Math.max(1, window.innerHeight - 8 - list.getBoundingClientRect().top - 5)
    const range = (page: { total: number; headers?: number[] }, top = list.scrollTop) =>
      pickerWindow(top, height(), itemHeight, page.total, page.headers)

    const fill = async () => {
      if (disposed || loading) return
      const size = Math.ceil(height() / itemHeight)
      const gap = cache ? missingRange(cache.rows, range(cache)) : [0, 3 * size]
      if (!gap) {
        if (cache) {
          const [start, end] = range(cache)
          if (cache.rows.size > end - start) {
            cache = mergeWindow(cache, { ...cache, offset: 0, items: [] }, [start, end])
            setData(cache)
          }
        }
        return
      }
      loading = true
      try {
        const selected = !cache && !query && props.value !== null ? props.value : undefined
        const page = await loader.current({
          offset: gap[0], limit: Math.min(500, gap[1] - gap[0]), query,
          ...(selected !== undefined ? { selected } : {}),
          ...(cache ? { revision: cache.revision } : {})
        })
        if (disposed) return
        if (!page.items.length && page.offset < page.total) throw new Error('Invalid picker page')
        const position = selected === undefined ? -1 : page.items.findIndex(item => item.value === selected)
        let top = list.scrollTop
        if (position >= 0) {
          const index = page.offset + position
          setActiveIndex(index)
          const selectedTop = pickerTop(index, itemHeight, page.headers)
          if (selectedTop + itemHeight > height()) {
            const maxTop = Math.max(0, pickerTop(page.total, itemHeight, page.headers) - height())
            top = Math.min(maxTop, Math.max(0, selectedTop - Math.floor(size / 2) * itemHeight))
            initialTop.current = top
          }
        }
        cache = mergeWindow(cache, page, range(page, top))
        setData(cache)
        schedule()
      } catch (reason) {
        if (!disposed) {
          disposed = true
          setError(reason instanceof Error ? reason.message : String(reason))
        }
      } finally {
        loading = false
      }
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fill)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(list)
    list.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      list.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [open, query, props.value])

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

  function choose(option: SearchSelectOption | undefined): void {
    if (option?.header) return
    if (option === undefined) {
      return
    }
    pendingEnter.current = null
    setOpen(false)
    props.onChange(option.value, option)
  }

  /** Filter input change: the filtered list restarts with no active option. */
  function onQueryChange(value: string): void {
    pendingEnter.current = null
    setQuery(value)
    setActiveIndex(-1)
  }

  useEffect(() => {
    if (open && pendingEnter.current !== null && data) {
      let index = pendingEnter.current
      while (data.headers?.includes(index)) index++
      choose(data.rows.get(index))
    }
  }, [open, data])

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      pendingEnter.current = null
      const list = listRef.current
      if (!list || !data?.total) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      const start = nextIndex(activeIndex, step, data.total)
      let index = start
      while (data.headers?.includes(index)) {
        index = nextIndex(index, step, data.total)
        if (index === start) return
      }
      setActiveIndex(index)
      const top = pickerTop(index, rowHeight, data.headers)
      if (top < list.scrollTop) list.scrollTop = top
      else if (top + rowHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = top + rowHeight - list.clientHeight
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      let index = Math.max(activeIndex, 0)
      while (data?.headers?.includes(index)) index++
      const option = data?.rows.get(index)
      if (!option && data && listRef.current) listRef.current.scrollTop = pickerTop(index, rowHeight, data.headers)
      pendingEnter.current = index
      choose(option)
    }
  }

  return (
    <div className={props.className === undefined ? 'search-select' : `search-select ${props.className}`} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="search-select-trigger"
        title={props.valueLabel}
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={props.disabled}
        onClick={() => (open ? setOpen(false) : openPanel())}
      >
        <props.icon />
        <PickerLabel label={props.valueLabel} badges={props.valueBadges} />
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
          <div ref={listRef} className="search-select-list" aria-busy={!data && !error} role="listbox" aria-label={props.ariaLabel}>
            {error ? <span role="alert">{error}</span> : !data ? (
              <span role="status">…</span>
            ) : data.total === 0 ? (
              <span className="search-select-empty">{props.labels.noMatch}</span>
            ) : (
              <div style={{ position: 'relative', height: pickerTop(data.total, rowHeight, data.headers) }}>
                {Array.from(data.rows, ([index, option]) => option.header ? (
                  <div key={option.value} className="search-select-option group-heading"
                    title={option.label} style={{ top: pickerTop(index, rowHeight, data.headers), height: rowHeight }}>
                    <PickerLabel label={option.label} badges={option.badges} />
                  </div>
                ) : (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    title={option.title ?? option.label}
                    aria-posinset={index + 1}
                    aria-setsize={data.total}
                    aria-selected={option.value === props.value}
                    className={index === activeIndex ? 'search-select-option active' : 'search-select-option'}
                    style={{ top: pickerTop(index, rowHeight, data.headers), height: rowHeight }}
                    data-value={option.value}
                    data-grouped={option.workspaceId ? true : undefined}
                    onMouseMove={() => setActiveIndex(index)}
                    onClick={() => choose(option)}
                  >
                    <PickerLabel label={option.label} badges={option.badges} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
