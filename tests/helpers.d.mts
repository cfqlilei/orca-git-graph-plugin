// tests/helpers.mjs 的 TS 侧声明（panel.test.tsx 复用夹具，tsc -p . 用）。
export declare function tmpRoot(): Promise<string>
export declare function cleanup(): Promise<void>
export declare const GIT_ENV: Record<string, string>
export declare function git(dir: string, ...args: string[]): Promise<string>
export declare function initRepo(dir: string): Promise<string>
