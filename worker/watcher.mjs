// .git watch debounce and worker push (plan §6.3.3 auto refresh, TC-014, D-003).
// Watches HEAD (file), refs (recursive directory) and index (file) under gitDir; pushes via the callback after a 400ms debounce.
// Before pushing, a content fingerprint is compared (HEAD + pointed-to ref + index byte size + refs tree signature): pseudo-events with unchanged content
// (e.g. the host's git status refreshing the index stat cache, or fs.watch initial events) are not pushed, sparing the panel pointless reloads.
// Watch failures set an explicit degraded flag and the panel degrades to manual refresh; deleted repos clean up their watches.
import { watch } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Default debounce window (ms). */
export const DEFAULT_DEBOUNCE_MS = 400

/**
 * Read gitDir/HEAD content as the revision token (raw content trimmed: a ref line or a detached sha).
 * @param {string} gitDir gitdir path
 */
async function headRevision(gitDir) {
  try {
    return (await readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
  } catch {
    return ''
  }
}

/**
 * Recursively collect a directory signature: `relative/path:mtime;…` (any add/remove/edit under refs changes it).
 * @param {string} dir directory path
 * @param {string} [prefix] relative prefix
 */
async function dirSignature(dir, prefix = '') {
  let out = ''
  let dirents
  try {
    dirents = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const dirent of dirents) {
    const full = join(dir, dirent.name)
    const rel = prefix === '' ? dirent.name : `${prefix}/${dirent.name}`
    if (dirent.isDirectory()) {
      out += await dirSignature(full, rel)
    } else {
      let mtime = ''
      try {
        mtime = String((await stat(full)).mtimeMs)
      } catch {
        mtime = 'gone'
      }
      out += `${rel}:${mtime};`
    }
  }
  return out
}

/**
 * Repository content fingerprint: HEAD content (worktree gitdir) + the pointed-to ref's content (loose ref under commonDir first,
 * falling back to packed-refs) + index byte size + the commonDir/refs tree signature.
 * The index uses byte size, not mtime: git status merely refreshing the stat cache (bytes unchanged) must not trigger a push,
 * while git add rewriting the index (bytes changed) must. A linked worktree's branch refs live in the main repo's common dir (D-011).
 * @param {string} gitDir worktree gitdir path
 * @param {string} commonDir shared gitdir path (same as gitDir for a plain repository)
 */
async function repoFingerprint(gitDir, commonDir) {
  const head = await headRevision(gitDir)
  let pointed = ''
  const refMatch = /^ref: (.+)$/.exec(head)
  if (refMatch) {
    try {
      pointed = (await readFile(join(commonDir, ...refMatch[1].split('/')), 'utf8')).trim()
    } catch {
      try {
        pointed = (await readFile(join(commonDir, 'packed-refs'), 'utf8')).trim()
      } catch {
        pointed = ''
      }
    }
  }
  let indexSize = ''
  try {
    indexSize = String((await stat(join(gitDir, 'index'))).size)
  } catch {
    indexSize = 'none'
  }
  const refsSig = await dirSignature(join(commonDir, 'refs'))
  return `${head}|${pointed}|${indexSize}|${refsSig}`
}

/**
 * Create the repository watcher.
 * @param {{ onChanged: (repoKey: string, revision: string) => void, debounceMs?: number }} opts
 *   onChanged: debounced change callback (the worker side wires it to orca.panels.post('graph.changed', …))
 * @returns {{
 *   watch(repoKey: string, gitDir: string, commonDir?: string): void,
 *   unwatch(repoKey: string): void,
 *   dispose(): void,
 *   status(): Record<string, { degraded: boolean, reason?: string }>
 * }}
 */
export function createRepoWatcher({ onChanged, debounceMs = DEFAULT_DEBOUNCE_MS }) {
  /** Watch state per repoKey: watcher handles, debounce timer, degradation info. */
  const entries = new Map()

  /** Clean up all watches and timers of one repo. */
  function cleanup(repoKey) {
    const entry = entries.get(repoKey)
    if (!entry) {
      return
    }
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
    }
    for (const watcher of entry.watchers) {
      watcher.close()
    }
    entries.delete(repoKey)
  }

  /** Trigger the debounce: multiple events inside the window merge into one callback; a vanished HEAD cleans up directly. */
  function schedule(repoKey) {
    const entry = entries.get(repoKey)
    if (!entry) {
      return
    }
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
    }
    entry.timer = setTimeout(() => {
      entry.timer = null
      const { gitDir, commonDir } = entry
      // HEAD unreadable: the repo is deleted, clean up watches (no more pushes)
      void stat(join(gitDir, 'HEAD')).then(
        () => {
          void Promise.all([headRevision(gitDir), repoFingerprint(gitDir, commonDir)]).then(([revision, fingerprint]) => {
            // Baseline not ready yet (events in the milliseconds after watch): only set the baseline, no push (real changes inside the window surface on the next event's diff)
            if (entry.fingerprint === null) {
              entry.fingerprint = fingerprint
              return
            }
            // Pseudo-event with unchanged content (stat cache refresh / initial event): no push
            if (fingerprint === entry.fingerprint) {
              return
            }
            entry.fingerprint = fingerprint
            onChanged(repoKey, revision)
          })
        },
        () => cleanup(repoKey)
      )
    }, debounceMs)
  }

  /**
   * Set up fs.watch on one target.
   * Failure (target missing / platform lacking recursive) → the repo degrades explicitly and cleans up.
   */
  function watchTarget(repoKey, target, recursive) {
    const entry = entries.get(repoKey)
    let watcher
    try {
      watcher = watch(target, { recursive }, () => schedule(repoKey))
    } catch (error) {
      degrade(repoKey, `fs.watch failed for ${target}: ${error.message}`)
      return
    }
    watcher.on('error', (error) => {
      // Watch broke: a deleted directory counts as cleanup, anything else degrades
      if (error.code === 'ENOENT') {
        cleanup(repoKey)
        return
      }
      degrade(repoKey, `fs.watch error for ${target}: ${error.message}`)
    })
    entry.watchers.push(watcher)
  }

  /** Explicit degradation: close all watches, record the reason (the panel degrades to manual refresh). */
  function degrade(repoKey, reason) {
    const entry = entries.get(repoKey)
    if (!entry) {
      return
    }
    for (const watcher of entry.watchers) {
      watcher.close()
    }
    entry.watchers = []
    if (entry.timer !== null) {
      clearTimeout(entry.timer)
      entry.timer = null
    }
    entry.degraded = true
    entry.reason = reason
  }

  return {
    /**
     * Start watching a repository.
     * @param {string} repoKey repository key
     * @param {string} gitDir worktree gitdir (the main repo's .git directory or the gitfile-resolved target)
     * @param {string} [commonDir] shared gitdir (a linked worktree's branch refs live in the main repo, D-011; defaults to gitDir)
     */
    watch(repoKey, gitDir, commonDir = gitDir) {
      // Repeat watch: clean up the old watches first, keep exactly one set
      cleanup(repoKey)
      entries.set(repoKey, { watchers: [], timer: null, degraded: false, fingerprint: null, gitDir, commonDir })
      // Establish the content fingerprint baseline asynchronously (earlier events only set the baseline, no push)
      void repoFingerprint(gitDir, commonDir).then((fingerprint) => {
        const entry = entries.get(repoKey)
        if (entry && entry.fingerprint === null) {
          entry.fingerprint = fingerprint
        }
      })
      // HEAD/index belong to the worktree gitdir; refs belong to the shared gitdir (identical in a plain repository)
      watchTarget(repoKey, join(gitDir, 'HEAD'), false)
      watchTarget(repoKey, join(commonDir, 'refs'), true)
      watchTarget(repoKey, join(gitDir, 'index'), false)
      // On setup failure (e.g. no recursive support) the degraded flag stays in entries
      const entry = entries.get(repoKey)
      if (entry.degraded === true && entry.watchers.length === 0) {
        entry.reason = entry.reason ?? 'unknown reason'
      }
    },
    /** Stop watching a repository. */
    unwatch(repoKey) {
      cleanup(repoKey)
    },
    /** Stop all watches. */
    dispose() {
      for (const repoKey of [...entries.keys()]) {
        cleanup(repoKey)
      }
    },
    /** Watch status per repository (degradation stays visible). */
    status() {
      const out = {}
      for (const [repoKey, entry] of entries) {
        out[repoKey] = entry.degraded ? { degraded: true, reason: entry.reason } : { degraded: false }
      }
      return out
    }
  }
}
