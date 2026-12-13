export function LineStats({ add, del }: { add: number | null; del: number | null }) {
  if (!Number.isFinite(add) || !Number.isFinite(del)) {
    return null
  }
  return (
    <span className="line-stats">
      <span className={add === 0 ? 'added tone-neutral' : 'added tone-success'}>+{add}</span>
      <span className={del === 0 ? 'removed tone-neutral' : 'removed tone-danger'}>-{del}</span>
    </span>
  )
}
