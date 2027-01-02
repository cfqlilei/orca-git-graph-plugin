function lowerBound(count, before) {
  let low = 0
  let high = count
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (before(mid)) low = mid + 1
    else high = mid
  }
  return low
}

export function pickerTop(index, rowHeight, headers) {
  if (!headers || headers.length < 2) return index * rowHeight
  const gaps = lowerBound(headers.length - 1, i => headers[i + 1] <= index)
  return index * rowHeight + gaps * 8
}

export function pickerWindow(top, height, rowHeight, total, headers) {
  const buffer = 2 * Math.ceil(height / rowHeight)
  const first = lowerBound(total, i => pickerTop(i, rowHeight, headers) + rowHeight <= top)
  const end = lowerBound(total, i => pickerTop(i, rowHeight, headers) < top + height)
  return [Math.max(0, first - buffer), Math.min(total, end + buffer)]
}

export function missingRange(rows, [start, end]) {
  while (start < end && rows.has(start)) start++
  if (start >= end) return null
  let next = start + 1
  while (next < end && !rows.has(next)) next++
  return [start, next]
}

export function mergeWindow(previous, page, [start, end]) {
  const rows = new Map()
  for (let index = start; index < end; index++) {
    const item = page.items[index - page.offset] ??
      (previous?.revision === page.revision ? previous.rows.get(index) : undefined)
    if (item !== undefined) rows.set(index, item)
  }
  return { rows, total: page.total, revision: page.revision, headers: page.headers }
}

export function nextIndex(index, step, total) {
  if (!total) return -1
  if (index < 0) return step < 0 ? total - 1 : 0
  return (index + step + total) % total
}
