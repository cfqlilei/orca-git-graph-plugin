// CMP-001 RegionSplit (DP-20261209-02 §6.2.3 item 4): the horizontal separator between the commit
// history and the changes region. A drag previews the new lower-region share straight on the main
// element's --lower-share custom property (no dispatch per pointermove), and only the release
// commits once through the caller; arrow keys step by a fixed pixel height, and a double press
// restores the default 3:1 split.
import { useEffect, useRef } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject
} from 'react'
import {
  DEFAULT_LOWER_SHARE,
  MAX_SHARE,
  MIN_SHARE,
  shareAfterStep,
  shareFromDrag
} from '../logic/region-split.mjs'

/** One drag gesture's origin: pointer position plus both measured region heights (px). */
interface DragState {
  startY: number
  startUpperPx: number
  startLowerPx: number
}

/** RegionSplit props. */
export interface RegionSplitProps {
  /** Committed lower-region share (the single state source; the drag only previews). */
  share: number
  /** The main element whose --lower-share property carries the current split. */
  mainRef: RefObject<HTMLElement | null>
  /** Commit one share: a release, one arrow-key step or the double-press reset. */
  onCommit: (share: number) => void
  /** Localized title / aria label. */
  label: string
}

/** Measured heights of the two region children of the main element (0 when absent). */
function regionHeightsOf(main: HTMLElement | null): { upperPx: number; lowerPx: number } {
  const upper = main === null ? null : main.querySelector('.upper-region')
  const lower = main === null ? null : main.querySelector('.lower-region')
  return {
    upperPx: upper === null ? 0 : upper.getBoundingClientRect().height,
    lowerPx: lower === null ? 0 : lower.getBoundingClientRect().height
  }
}

/** Write one preview share onto the main element's custom property. */
function applyPreview(main: HTMLElement | null, share: number): void {
  if (main !== null) {
    main.style.setProperty('--lower-share', String(share))
  }
}

/** Horizontal splitter: pointer drag, arrow-key steps and double-press reset. */
export function RegionSplit(props: RegionSplitProps) {
  const dragRef = useRef<DragState | null>(null)
  // The unmount cleanup reads the last committed share: restoring a stale closure value would
  // put the preview back after the panel has already rendered the committed split.
  const shareRef = useRef(props.share)
  shareRef.current = props.share
  // Unmount ends any gesture that never saw its pointerup (region collapse, workspace switch).
  useEffect(
    () => () => {
      document.body.classList.remove('rows-resizing')
      applyPreview(props.mainRef.current, shareRef.current)
    },
    [props.mainRef]
  )

  /** Pointer press: capture the pointer and record the gesture origin. */
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    const { upperPx, lowerPx } = regionHeightsOf(props.mainRef.current)
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { startY: event.clientY, startUpperPx: upperPx, startLowerPx: lowerPx }
    document.body.classList.add('rows-resizing')
  }

  /** Share the current pointer position maps to (null while no gesture is active). */
  function previewOf(event: ReactPointerEvent<HTMLDivElement>): number | null {
    const drag = dragRef.current
    if (drag === null) {
      return null
    }
    return shareFromDrag({
      startLowerPx: drag.startLowerPx,
      startUpperPx: drag.startUpperPx,
      deltaY: event.clientY - drag.startY
    })
  }

  /** Pointer move: preview the clamped share on the custom property (no dispatch). */
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const share = previewOf(event)
    if (share !== null) {
      applyPreview(props.mainRef.current, share)
    }
  }

  /** End the gesture and drop the body-wide resize cursor. */
  function finishDrag(): void {
    dragRef.current = null
    document.body.classList.remove('rows-resizing')
  }

  /** Pointer release: commit the final share once; a press without movement commits nothing. */
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current
    if (drag === null) {
      return
    }
    const share = previewOf(event)
    finishDrag()
    if (event.clientY !== drag.startY && share !== null) {
      props.onCommit(share)
    } else {
      // A press without movement is not a drag: drop the preview, keep the committed share.
      applyPreview(props.mainRef.current, shareRef.current)
    }
  }

  /** Pointer cancel: discard the preview without writing a share. */
  function onPointerCancel(): void {
    if (dragRef.current !== null) {
      finishDrag()
      applyPreview(props.mainRef.current, shareRef.current)
    }
  }

  /** Arrow keys step by the fixed pixel height and commit at once (keyboard-only path). */
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
      return
    }
    event.preventDefault()
    const { upperPx, lowerPx } = regionHeightsOf(props.mainRef.current)
    // ArrowUp pushes the splitter up: the lower region grows, matching the pointer drag.
    const direction = event.key === 'ArrowUp' ? 1 : -1
    props.onCommit(shareAfterStep({ share: shareRef.current, direction, totalPx: upperPx + lowerPx }))
  }

  /** Double press: restore the default share at once. */
  function onDoubleClick(): void {
    props.onCommit(DEFAULT_LOWER_SHARE)
  }

  return (
    <div
      className="region-split"
      role="separator"
      aria-orientation="horizontal"
      aria-label={props.label}
      title={props.label}
      aria-valuemin={MIN_SHARE * 100}
      aria-valuemax={MAX_SHARE * 100}
      aria-valuenow={Math.round(props.share * 100)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={onKeyDown}
      onDoubleClick={onDoubleClick}
    />
  )
}
