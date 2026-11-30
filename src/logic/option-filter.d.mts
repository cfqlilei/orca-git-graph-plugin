// TS-side declarations for logic/option-filter.mjs (searchable picker option filter).

export declare function filterOptions<T extends { value: string; label: string }>(
  options: T[],
  query: string
): T[]
