// Row copy items (plan DP-20261201-11 §6.2.3 item 2): the clipboard text each copy menu id resolves
// from the row and the panel facts. Pure so node --test covers every value rule; the view only
// writes the returned text through the click gesture's clipboard path.
import { copyBranchLabelOf } from './refs-cell.mjs'

/** Tag ref decoration prefix (the same one the refs cell classifies). */
const TAG = 'tag: '

/**
 * Clipboard text of one row-menu copy item.
 * @param {string} id copy item id (copyBranch/copyTag/copySha/copyRemote/copyPath)
 * @param {{sha: string, refs: string[]}} row table row view model
 * @param {object} ctx panel facts
 * @param {ReadonlySet<string>} ctx.localBranches local branch names of the repository (ref classification)
 * @param {string | null} ctx.remoteUrl selected repository's remote address
 * @param {string | null} ctx.workspacePath focused workspace path
 * @param {string | null} [ctx.targetRef] expanded ref right-clicked: the copy-branch rule reads it instead of the row refs
 * @returns {string | null} clipboard text; null when the item has nothing to copy right now
 */
export function rowCopyTextOf(id, row, ctx) {
  switch (id) {
    case 'copyBranch': {
      // An expanded-ref right-click names its own ref; otherwise the row's primary badge decides.
      const refs = typeof ctx.targetRef === 'string' && ctx.targetRef !== '' ? [ctx.targetRef] : row.refs
      return copyBranchLabelOf(refs, ctx.localBranches)
    }
    case 'copyTag': {
      const tag = row.refs.find((ref) => ref.startsWith(TAG))
      return tag === undefined ? null : tag.slice(TAG.length)
    }
    case 'copySha':
      return row.sha
    case 'copyRemote':
      return ctx.remoteUrl
    case 'copyPath':
      return ctx.workspacePath
    default:
      return null
  }
}
