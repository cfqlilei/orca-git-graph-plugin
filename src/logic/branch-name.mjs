// Local branch-name checks (plan DP-20261201-11 §6.2.3 item 3): the name dialog states only the
// two rules it can explain locally; every other reference-format rule belongs to the host
// (`git check-ref-format` and the runtime's branch validator), whose refusal reason is shown back.

/**
 * Local validation of one new branch name.
 * @param {string} name branch name as typed
 * @returns {string | null} error key ('nameRequired' | 'leadingDash'), null when acceptable
 */
export function branchNameErrorKey(name) {
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (trimmed === '') {
    return 'nameRequired'
  }
  if (trimmed.startsWith('-')) {
    return 'leadingDash'
  }
  return null
}
