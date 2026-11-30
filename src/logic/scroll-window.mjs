// Scroll trigger predicates (plan §6.2.3.4): the upper table's onScroll handler asks these pure
// functions before it starts a block load, so the thresholds stay testable without a DOM.

/** Distance from an edge that triggers a load, in viewport heights. */
export const NEAR_EDGE_SCREENS = 1

/**
 * Whether the viewport sits within one screen of the bottom (load older rows).
 * @param {{scrollTop: number, clientHeight: number, scrollHeight: number}} metrics viewport metrics
 * @returns {boolean}
 */
export function nearBottom({ scrollTop, clientHeight, scrollHeight }) {
  return clientHeight > 0 && scrollTop + clientHeight >= scrollHeight - NEAR_EDGE_SCREENS * clientHeight
}

/**
 * Whether the viewport sits within one screen of the top (load newer rows).
 * @param {{scrollTop: number, clientHeight: number}} metrics viewport metrics
 * @returns {boolean}
 */
export function nearTop({ scrollTop, clientHeight }) {
  return clientHeight > 0 && scrollTop <= NEAR_EDGE_SCREENS * clientHeight
}

/**
 * Whether the content fails to fill one screen and older rows remain (refill until the screen
 * fills, the history ends or the window cap stops the requests).
 * @param {{scrollHeight: number, clientHeight: number, hasMoreOlder: boolean,
 *   loadingDirection: 'older' | 'newer' | null}} metrics viewport metrics plus load state
 * @returns {boolean}
 */
export function shouldFill({ scrollHeight, clientHeight, hasMoreOlder, loadingDirection }) {
  return clientHeight > 0 && scrollHeight <= clientHeight && hasMoreOlder === true && loadingDirection === null
}
