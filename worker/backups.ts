export const DAY = 24 * 60 * 60 * 1000

/** ISO week key, e.g. 2026-W50 */
function isoWeek(t: number) {
  const d = new Date(t)
  d.setUTCHours(0, 0, 0, 0)
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7))
  const week1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  const week = 1 + Math.round(((d.getTime() - week1.getTime()) / DAY - 3 + ((week1.getUTCDay() + 6) % 7)) / 7)
  return `${d.getUTCFullYear()}-W${week}`
}

/**
 * Which backups to keep (grandfather-father-son): newest per day for 7 days, per week for 4 weeks,
 * per month for 12 months, per year forever – plus always the newest one.
 */
export function backupsToKeep(rows: { id: number; created_at: number }[], now: number): Set<number> {
  const sorted = [...rows].sort((a, b) => b.created_at - a.created_at)
  const keep = new Set<number>()
  if (sorted[0]) keep.add(sorted[0].id)
  const rules: [number, (t: number) => string][] = [
    [7 * DAY, (t) => new Date(t).toISOString().slice(0, 10)],
    [28 * DAY, isoWeek],
    [366 * DAY, (t) => new Date(t).toISOString().slice(0, 7)],
    [Infinity, (t) => new Date(t).toISOString().slice(0, 4)],
  ]
  for (const [maxAge, bucket] of rules) {
    const seen = new Set<string>()
    for (const r of sorted) {
      if (now - r.created_at > maxAge) continue
      const k = bucket(r.created_at)
      if (seen.has(k)) continue
      seen.add(k)
      keep.add(r.id)
    }
  }
  return keep
}
