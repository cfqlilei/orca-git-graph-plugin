export function pickerWindow(top, height, rowHeight, total) {
  const buffer = 2 * Math.ceil(height / rowHeight)
  return [Math.max(0, Math.floor(top / rowHeight) - buffer),
    Math.min(total, Math.ceil((top + height) / rowHeight) + buffer)]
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
  return { rows, total: page.total, revision: page.revision }
}

export function nextIndex(index, step, total) {
  if (!total) return -1
  if (index < 0) return step < 0 ? total - 1 : 0
  return (index + step + total) % total
}
