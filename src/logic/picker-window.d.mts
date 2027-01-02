type Range = [number, number]
export interface PickerWindow<T> {
  headers?: number[]
  rows: Map<number, T>
  total: number
  revision: string
}
export function pickerTop(index: number, rowHeight: number, headers?: number[]): number
export function pickerWindow(top: number, height: number, rowHeight: number, total: number, headers?: number[]): Range
export function missingRange(rows: Map<number, unknown>, range: Range): Range | null
export function mergeWindow<T>(previous: PickerWindow<T> | null,
  page: { headers?: number[]; items: T[]; offset: number; total: number; revision: string }, range: Range): PickerWindow<T>
export function nextIndex(index: number, step: number, total: number): number
