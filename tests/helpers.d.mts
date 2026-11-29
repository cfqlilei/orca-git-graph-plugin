// TS-side declarations for tests/helpers.mjs (used by tsc -p .).
export declare function tmpRoot(): Promise<string>
export declare function cleanup(): Promise<void>
export declare const GIT_ENV: Record<string, string>
export declare function git(dir: string, ...args: string[]): Promise<string>
export declare function initRepo(dir: string): Promise<string>
