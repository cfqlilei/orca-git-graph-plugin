// Graph column horizontal scroll geometry (20261201 graph column narrow/scroll plan §6.2.3): the
// content offset, thumb size/position and the drag/wheel mappings as pure functions, so every row
// and the scrollbar overlay read the same single scroll state.

/** Smallest thumb width (px): a 24px track still leaves an 8px drag travel. */
export const GRAPH_THUMB_MIN_PX = 16

/** Auto-follow animation duration (ms) for the graph column's vertical-scroll following. */
export const GRAPH_FOLLOW_MS = 200

/** Anchor-line share of the upper viewport height: the follow anchors on the row crossing this share
 * below the container's top edge (0.25 = a quarter down). */
export const GRAPH_ANCHOR_RATIO = 0.25

/**
 * Vertical anchor line of the upper scroll viewport. The follow anchors on the first row whose bottom
 * crosses it: a quarter down the container reads as the row being read, while the top edge anchored
 * on a row that was already leaving the viewport. A non-finite height counts as 0 (line at the top
 * edge) and a negative one clamps to it.
 * @param {number} containerTop viewport top edge (px, client coordinates)
 * @param {number} clientHeight viewport visible height (px)
 * @returns {number} anchor line (px, client coordinates)
 */
export function graphAnchorLine(containerTop, clientHeight) {
  const height = Number.isFinite(clientHeight) ? Math.max(clientHeight, 0) : 0
  return containerTop + height * GRAPH_ANCHOR_RATIO
}

/**
 * Clamp a scroll position into [0, max]; a non-finite value counts as 0.
 * @param {number} scrollLeft requested scroll position (px)
 * @param {number} max scroll range (px)
 * @returns {number}
 */
function clampScroll(scrollLeft, max) {
  if (!Number.isFinite(scrollLeft)) {
    return 0
  }
  return Math.min(Math.max(scrollLeft, 0), max)
}

/**
 * Scroll range of the graph content inside its column.
 * @param {number} contentWidth lane content width (px)
 * @param {number} columnWidth rendered column width (px)
 * @returns {number} max scrollLeft (0 when the content fits)
 */
export function graphScrollMax(contentWidth, columnWidth) {
  return Math.max(0, contentWidth - columnWidth)
}

/**
 * Horizontal offset of the graph content: center it while it fits, otherwise slide left by the
 * clamped scroll position. One formula covers both states.
 * @param {number} contentWidth lane content width (px)
 * @param {number} columnWidth rendered column width (px)
 * @param {number} scrollLeft requested scroll position (px)
 * @returns {number} translateX of the content (px)
 */
export function graphOffsetOf(contentWidth, columnWidth, scrollLeft) {
  const max = graphScrollMax(contentWidth, columnWidth)
  return Math.max(0, (columnWidth - contentWidth) / 2) - clampScroll(scrollLeft, max)
}

/**
 * Thumb width of the graph scrollbar: proportional to the visible share of the content, floored
 * at GRAPH_THUMB_MIN_PX and capped at the track width.
 * @param {number} trackWidth track width, i.e. the rendered graph column width (px)
 * @param {number} contentWidth lane content width (px)
 * @param {number} columnWidth rendered column width (px)
 * @returns {number} thumb width (px); 0 without overflow (the overlay is not rendered)
 */
export function graphThumbWidth(trackWidth, contentWidth, columnWidth) {
  if (graphScrollMax(contentWidth, columnWidth) === 0) {
    return 0
  }
  return Math.min(trackWidth, Math.max(GRAPH_THUMB_MIN_PX, (trackWidth * columnWidth) / contentWidth))
}

/**
 * Left position of the thumb inside its track: linear in the clamped scroll position.
 * @param {number} trackWidth track width (px)
 * @param {number} thumbWidth thumb width (px)
 * @param {number} scrollLeft current scroll position (px)
 * @param {number} max scroll range (px)
 * @returns {number} thumb left offset (px)
 */
export function graphThumbLeft(trackWidth, thumbWidth, scrollLeft, max) {
  const travel = trackWidth - thumbWidth
  if (travel <= 0 || max <= 0) {
    return 0
  }
  return (travel * clampScroll(scrollLeft, max)) / max
}

/**
 * Scroll position after dragging the thumb by a pointer delta: the drag travel maps onto the
 * scroll range (one pixel of travel moves max / travel pixels of content).
 * @param {number} startScroll scroll position at pointerdown (px)
 * @param {number} deltaX horizontal pointer movement since pointerdown (px)
 * @param {number} trackWidth track width (px)
 * @param {number} thumbWidth thumb width (px)
 * @param {number} max scroll range (px)
 * @returns {number} clamped scroll position (px)
 */
export function graphScrollFromThumbDrag(startScroll, deltaX, trackWidth, thumbWidth, max) {
  const travel = trackWidth - thumbWidth
  if (travel <= 0 || max <= 0) {
    return clampScroll(startScroll, max)
  }
  return clampScroll(startScroll + (deltaX * max) / travel, max)
}

/**
 * Scroll position after a wheel delta; a non-finite delta leaves the position unchanged.
 * @param {number} scrollLeft current scroll position (px)
 * @param {number} delta wheel delta (deltaX, or deltaY when deltaX is 0)
 * @param {number} max scroll range (px)
 * @returns {number} clamped scroll position (px)
 */
export function graphScrollFromWheel(scrollLeft, delta, max) {
  return clampScroll(scrollLeft + (Number.isFinite(delta) ? delta : 0), max)
}

/**
 * Whether a node circle sits fully inside the graph column at a given scroll position: the on-screen
 * center is `nodeX − scrollLeft`, and both outer edges must stay within [0, columnWidth].
 * @param {number} nodeX node center in content coordinates (px)
 * @param {number} scrollLeft clamped scroll position (px)
 * @param {number} columnWidth rendered column width (px)
 * @param {number} radius node radius (px)
 * @returns {boolean} true when the whole circle is visible
 */
export function graphNodeVisible(nodeX, scrollLeft, columnWidth, radius) {
  const x = nodeX - scrollLeft
  return x - radius >= 0 && x + radius <= columnWidth
}

/**
 * Scroll target that puts a node center onto the column center, clamped to the scroll range.
 * @param {number} nodeX node center in content coordinates (px)
 * @param {number} columnWidth rendered column width (px)
 * @param {number} max scroll range (px)
 * @returns {number} clamped scroll target (px)
 */
export function graphFollowTarget(nodeX, columnWidth, max) {
  return clampScroll(nodeX - columnWidth / 2, max)
}

/**
 * Ease-out curve of the follow animation: progress clamped to [0, 1], then 1 − (1 − t)³.
 * @param {number} progress animation progress (NaN counts as 0)
 * @returns {number} eased progress in [0, 1]
 */
export function graphEaseOut(progress) {
  const t = Math.min(Math.max(Number.isNaN(progress) ? 0 : progress, 0), 1)
  return 1 - (1 - t) ** 3
}
