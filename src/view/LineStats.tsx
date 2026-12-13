export function LineStats({ add, del }: { add: number | null; del: number | null }) {
  if (!Number.isFinite(add) || !Number.isFinite(del)) {
    return null
  }
  return (
    <span className="line-stats">
      <span className="added">+{add}</span>
      <span className="removed">-{del}</span>
    </span>
  )
}
