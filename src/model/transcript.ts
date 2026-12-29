import type { TextPart } from './media'
import { mentionsIn, mentionText, stampText, withoutMarks } from './writtenText'

/*
 * A transcript is a Markdown document like any other: a list, and before each entry the second of the
 * recording at which it begins.
 *
 *   - 1:12 **Anna:** Am Freitag passt es mir gut.
 *   - 1:31 **@{k7Rm2xP|Ben}:** Mir auch.
 *
 * Who speaks may be missing, or linked. Until 1.18.0 it was a paragraph `[1:12 Anna] ...`; those stay
 * as they are and are read the same. Everything that reads or changes a transcript does it through here.
 */

const TIME = String.raw`\d+(?::\d\d){1,2}`
const HEAD = new RegExp(String.raw`^(?:(\[)(${TIME})(?: ([^\]\n]+))?\]|[-*+] (?:(${TIME})(?=\s|$) ?)?(?:\*\*([^\n]+?)(?::\*\*|\*\*:))?) ?`, 'gmd')

/** One entry; `at` and `who` say where the time and the name stand. */
export type Said = { from: number; to: number; /** second */ start?: number; time?: string; at?: [from: number, to: number]; /** as it is read */ name?: string; /** if it is linked */ id?: string; who?: [from: number, to: number]; /** where what was said begins */ words: number; /** `[1:12 Anna]` */ old?: boolean }

export const secondsOf = (time: string) => time.split(':').reduce((n, x) => n * 60 + Number(x), 0)

/** All entries that say when or by whom. What stands between them is somebody's own text. */
export function saidIn(text: string): Said[] {
  const heads = [...text.matchAll(HEAD)].filter((m) => m[2] || m[4] || m[5])
  return heads.map((m, i) => {
    const time = m[2] ?? m[4], name = m[3] ?? m[5], at = m.indices![m[2] ? 2 : 4], who = m.indices![m[3] ? 3 : 5], sign = name ? mentionsIn(name)[0] : undefined
    const next = heads[i + 1]?.index ?? text.length, gap = /\n[^\S\n]*\n(?=\S)/.exec(text.slice(m.index, next))
    return {
      from: m.index,
      to: gap ? m.index + gap.index : next,
      ...(time ? { start: secondsOf(time), time, at } : {}),
      ...(name ? { name: withoutMarks(name).trim(), who, ...(sign?.ids.length === 1 ? { id: sign.ids[0] } : {}) } : {}),
      words: m.index + m[0].length,
      ...(m[1] ? { old: true } : {}),
    }
  })
}

/** How somebody is written before what they said: linked if it is known who it is. */
export const speakerText = (name: string, id?: string) => (id ? mentionText([id], name) : name)

/** A new paragraph after so many seconds, even if the same person goes on. */
const LONGEST = 30
export type Part = TextPart & { /** of the address book */ id?: string }
export function transcriptText(parts: Part[]) {
  const lines: Part[] = []
  for (const p of parts) {
    const last = lines.at(-1)
    if (last && last.speaker === p.speaker && last.id === p.id && (p.start === undefined || (last.start !== undefined && p.start - last.start < LONGEST))) last.text += ` ${p.text.trim()}`
    else lines.push({ ...p, text: p.text.trim() })
  }
  const listed = (l: Part) => l.start !== undefined || !!l.speaker
  return lines
    .map((l, i) => {
      const text = listed(l) ? [`-${l.start === undefined ? '' : ` ${stampText(l.start)}`}`, ...(l.speaker ? [`**${speakerText(l.speaker.replace(/\*+/g, ''), l.id)}:**`] : []), l.text.replace(/\n(?=[^\n])/g, '\n  ')].join(' ') : l.text
      return i ? `${listed(l) && listed(lines[i - 1]) ? '\n' : '\n\n'}${text}` : text
    })
    .join('')
}

/** All of it in order, also what somebody wrote in between without a time. */
export function transcriptParts(text: string): (Partial<Said> & { text: string })[] {
  const out: (Partial<Said> & { text: string })[] = [], own = (from: number, to: number) => {
    for (const p of text.slice(from, to).split(/\n\s*\n/)) if (p.trim()) out.push({ text: p.trim() })
  }
  let at = 0
  for (const s of saidIn(text)) {
    own(at, s.from)
    out.push({ ...s, text: text.slice(s.words, s.to).replace(/\n {2,}/g, '\n').trim() })
    at = s.to
  }
  own(at, text.length)
  return out
}
