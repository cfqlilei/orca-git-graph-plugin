// Read-only git runner (plan §6.3.3 "worker data command surface and read-only git subcommand allowlist", TC-007).
// Dual constraint: subcommand allowlist + dangerous-argument denylist; every command injects --no-optional-locks to avoid lock contention with the host's git.
// Outside the allowlist / denylist hit / git non-zero exit: throw immediately (never silent, no fallback).
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

/** Read-only subcommand allowlist (closed set at the subcommand level). */
const SUBCOMMAND_WHITELIST = new Set([
  'log',
  'show',
  'diff',
  'diff-tree',
  'status',
  'for-each-ref',
  'rev-list',
  'rev-parse',
  'ls-files'
])

/** Dangerous-argument denylist (prefix match): runs external commands, invokes external diffs, writes files. */
const ARG_BLACKLIST_PREFIXES = ['--exec', '--output', '--ext-diff', '--upload-pack', '--receive-pack']

/** Max stderr summary length (error messages stay bounded). */
const STDERR_SUMMARY_MAX = 500

/**
 * Assemble the full git argv: the global option --no-optional-locks goes before the subcommand.
 * @param {string} subcommand subcommand inside the allowlist
 * @param {string[]} args subcommand arguments
 */
export function buildGitArgs(subcommand, args) {
  if (!SUBCOMMAND_WHITELIST.has(subcommand)) {
    throw new Error(`git subcommand is not allowlisted, refusing to run: ${subcommand} (allowlist: ${[...SUBCOMMAND_WHITELIST].join(' ')})`)
  }
  for (const arg of args) {
    if (typeof arg !== 'string') {
      throw new Error(`git arguments must be strings, refusing to run: ${String(arg)}`)
    }
    if (ARG_BLACKLIST_PREFIXES.some((prefix) => arg === prefix || arg.startsWith(`${prefix}=`))) {
      throw new Error(`git argument is blocklisted (${arg}), refusing to run`)
    }
  }
  return ['--no-optional-locks', subcommand, ...args]
}

/**
 * Run a read-only git subcommand and return stdout.
 * @param {string} cwd repository working directory
 * @param {string} subcommand subcommand inside the allowlist
 * @param {string[]} args subcommand arguments
 * @returns {Promise<string>} stdout
 * @throws allowlist/denylist rejection, git non-zero exit (error message carries an stderr summary)
 */
export async function runGit(cwd, subcommand, args = []) {
  const argv = buildGitArgs(subcommand, args)
  try {
    const { stdout } = await exec('git', argv, {
      cwd,
      maxBuffer: 32 * 1024 * 1024,
      env: process.env
    })
    return stdout
  } catch (error) {
    const stderr = typeof error.stderr === 'string' ? error.stderr : ''
    const summary = stderr.trim().slice(0, STDERR_SUMMARY_MAX) || `exit code ${error.code ?? 'unknown'}`
    throw new Error(`git ${subcommand} failed: ${summary}`)
  }
}
