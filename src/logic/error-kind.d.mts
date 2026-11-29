// TS-side declarations for error-kind.mjs (used by tsc -p .).
/** The four panel error states (TC-006). */
export type ErrorKind = 'noContext' | 'hostTooOld' | 'hostUnavailable' | 'readFailed'

export declare function classifyError(error: unknown): ErrorKind
export declare function errorKindOfPing(answer: { ok: boolean } | null | undefined): ErrorKind | null
