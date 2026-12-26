import { locale } from '@/i18n'
import type { Photo } from './photos'

/** A point in time with photos of its own. */
export type Stop = { at: number; label: string; ids: string[] }

/** More would take too long: the closest ones become one. */
const MOST = 12

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat(locale, options)
  return (at: number) => f.format(at)
}
/** From coarse to fine. */
const UNITS = [
  format({ year: 'numeric' }),
  format({ month: 'short', year: 'numeric' }),
  format({ day: 'numeric', month: 'short', year: 'numeric' }),
  format({ day: 'numeric', month: 'short', hour: 'numeric' }),
]

/** The points in time the photos are from: months, or years if those are too many, or days or hours if they are all from one month. */
export function stopsOf(photos: Photo[]): Stop[] {
  const dated = photos.filter((p) => p.at !== undefined).toSorted((a, b) => a.at! - b.at!)
  const count = (name: (at: number) => string) => new Set(dated.map((p) => name(p.at!))).size
  // months instead of years, as long as there are not too many
  const unit = UNITS.find((name, i) => count(name) > 1 && (i > 0 || count(UNITS[1]) > MOST)) ?? UNITS[0]
  const groups: Photo[][] = []
  for (const p of dated) {
    const last = groups.at(-1)
    if (last && unit(last[0].at!) === unit(p.at!)) last.push(p)
    else groups.push([p])
  }
  while (groups.length > MOST) {
    const gaps = groups.slice(1).map((g, i) => g[0].at! - groups[i].at(-1)!.at!), i = gaps.indexOf(Math.min(...gaps))
    groups.splice(i, 2, [...groups[i], ...groups[i + 1]])
  }
  return groups.map((g) => {
    const from = unit(g[0].at!), to = unit(g.at(-1)!.at!)
    return { at: g.reduce((sum, p) => sum + p.at!, 0) / g.length, label: from === to ? from : `${from} – ${to}`, ids: g.map((p) => p.id) }
  })
}

/** "2003", "7.2003", "5.7.2003" or "2003-07-05"; what is not said is in the middle. */
export function readTime(text: string) {
  const t = text.trim(), german = /^(?:(?:(\d{1,2})\.\s*)?(\d{1,2})[./]\s*)?(\d{4})$/.exec(t), iso = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(t)
  const [y, m, d] = german ? [german[3], german[2], german[1]] : iso ? iso.slice(1) : []
  if (!y) return
  const month = m ? Number(m) - 1 : 6, day = d ? Number(d) : m ? 15 : 1, at = new Date(Number(y), month, day, 12)
  return at.getMonth() === month && at.getDate() === day ? at.getTime() : undefined
}
