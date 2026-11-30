// TS-side declarations for logic/location-text.mjs (footer middle-ellipsis split).
export interface LocationParts {
  /** Leading text including its trailing separator; may be empty. */
  head: string
  /** Last path segment, pinned at the end of the row. */
  tail: string
}

export declare function splitLocation(text: string): LocationParts
