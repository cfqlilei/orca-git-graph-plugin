type Range = [number, number]
export interface PickerWindow<T> {
  rows: Map<number, T>
  total: number
  revision: string
}
export function pickerWindow(top: number, height: number, rowHeight: number, total: number): Range
export function missingRange(rows: Map<number, unknown>, range: Range): Range | null
export function mergeWindow<T>(previous: PickerWindow<T> | null,
  page: { items: T[]; offset: number; total: number; revision: string }, range: Range): PickerWindow<T>
export function nextIndex(index: number, step: number, total: number): number
