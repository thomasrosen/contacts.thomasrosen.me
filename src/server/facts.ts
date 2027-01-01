import type * as Y from 'yjs'
import { factPages, factSource, keepNoteSigns, sameSentence, writeSource } from '../model/factText'
import { liveFacts, type Fact } from '../model/facts'
import { isId, uid } from '../model/ids'
import type { Media } from '../model/media'
import { getThing, isDeleted, propsOf, softDeleteThing } from '../model/ops'
import type { HistoryItem } from '../model/schema'
import type { NoteHost, Origin } from './notes'
import type { Sql } from './ports'

/*
 * Facts are documents too: each has one in the library with the same id (`props.fact`). It says the
 * sentence with whom its words mean (`@{ID|words}`, factText.ts) and is linked with what the fact as
 * a whole belongs to. So a fact has versions and notes like every text, and who is named in it
 * stands in `media_mentions` with everything else.
 *
 * What is read from the sentence (relations, times, open words) stays in the address book, where the
 * views of facts take it from, also offline. Whichever of the two was changed is carried over to the
 * other here, like with notes (notes.ts); if both changed, the document wins and the other stays
 * among its versions. `media_facts` knows what both said last.
 */

export type FactHost = Pick<NoteHost, 'sql' | 'all' | 'seqOf' | 'read' | 'write' | 'remember' | 'change'> & {
  create: (id: string, text: string, things: string[], n: Origin) => void
  file: (id: string) => Media | undefined
}
type Known = { id: string; /** what the fact said and what it was connected with */ said: string; /** the same of the document */ doc: string; pages: string; links: string; seq: number; live: number }

/** So long after the last word somebody wrote, the document gets the mentions the app found in it by itself. */
const QUIET = 60_000

export const factsTable = (sql: Sql) => void sql.exec('CREATE TABLE IF NOT EXISTS media_facts (id TEXT PRIMARY KEY, said TEXT NOT NULL, doc TEXT NOT NULL, pages TEXT NOT NULL, links TEXT NOT NULL, seq INTEGER NOT NULL, live INTEGER NOT NULL)')

export function matchFacts(doc: Y.Doc, host: FactHost) {
  const { sql } = host
  const known = new Map(sql.exec<Known>('SELECT * FROM media_facts').toArray().map((k) => [k.id, k]))
  const media = new Map(host.all().map((m) => [m.id, m]))
  const saying = (f: Fact) => ({ text: factSource(f), pages: factPages(doc, f) })
  const pagesIn = (m: Media) => [...new Set(m.links.map((l) => l.thing))].sort()
  /** Both say the same now. */
  const keep = (id: string, said: string, pages: string[], links = pages, live = true) => {
    const now: Known = { id, said, doc: host.read(id), pages: pages.join(), links: links.join(), seq: host.seqOf(id), live: live ? 1 : 0 }, k = known.get(id)
    if (k && (Object.keys(now) as (keyof Known)[]).every((x) => k[x] === now[x])) return
    sql.exec('INSERT OR REPLACE INTO media_facts (id, said, doc, pages, links, seq, live) VALUES (?, ?, ?, ?, ?, ?, ?)', now.id, now.said, now.doc, now.pages, now.links, now.seq, now.live)
  }
  /** The document says what the fact says. */
  const write = (m: Media, { text, pages }: ReturnType<typeof saying>, by: string) => {
    const now = host.read(m.id), next = keepNoteSigns(doc, now, text, host.file)
    if (now !== next) host.write(m.id, next, by)
    if (pagesIn(m).join() !== pages.join()) host.change(m.id, (x) => ({ ...x, links: [...x.links.filter((l) => pages.includes(l.thing)), ...pages.filter((p) => !x.links.some((l) => l.thing === p)).map((thing) => ({ id: uid(), thing }))] }))
    keep(m.id, text, pages)
  }
  const factNow = (id: string) => liveFacts(doc).find((f) => f.id === id)

  const found = new Set<string>()
  for (const f of liveFacts(doc)) {
    if (!isId(f.id) || !f.text) continue
    found.add(f.id)
    const { id } = f, k = known.get(id), m = media.get(id), now = saying(f), words = propsOf(f.t, 'text')[0]?.[1], by = f.changed?.by || f.by
    if (!m) {
      host.create(id, now.text, now.pages, { by: f.by, at: f.at, changedBy: by, changedAt: f.changed?.at ?? f.at, before: (words?.get('history') as Y.Array<HistoryItem> | undefined)?.toArray() ?? [] })
      keep(id, now.text, now.pages)
      continue
    }
    if (m.deletedAt) {
      if (k?.live) {
        // the document was put into the trash
        softDeleteThing(doc, m.updatedBy || by, id)
        keep(id, now.text, now.pages, pagesIn(m), false)
        continue
      }
      // the fact was brought back
      host.change(id, (x) => ({ ...x, deletedAt: undefined, updatedAt: Date.now(), updatedBy: by }))
    }
    const text = k?.seq === host.seqOf(id) ? k.doc : host.read(id), pages = pagesIn(m)
    const newFact = !k || k.said !== now.text || k.pages !== now.pages.join(), newDoc = k ? text !== k.doc || pages.join() !== k.links : text !== now.text
    if (newDoc && text.trim()) {
      // not where the page it was written on carried it over itself
      if (k && newFact && k.said !== now.text && !sameSentence(doc, f, text, host.file)) host.remember(id, now.text, by, f.changed?.at ?? Date.now())
      if (!writeSource(doc, m.updatedBy || by, f, k?.doc ?? '', text, k && pages.join() === k.links ? now.pages : pages, host.file)) continue
      const after = factNow(id)
      // as it was written; what the app found in it by itself follows later, not under somebody's hands
      if (after) keep(id, factSource(after), factPages(doc, after), pages)
    } else if (newFact && !newDoc) write(m, now, by)
    else if (!newDoc && text !== now.text && keepNoteSigns(doc, text, now.text, host.file) !== text && Date.now() - m.updatedAt > QUIET) write(m, now, m.updatedBy || by)
    else if (!newDoc) keep(id, now.text, now.pages, pages)
  }

  for (const k of known.values()) {
    if (found.has(k.id)) continue
    const t = getThing(doc, k.id), m = media.get(k.id)
    if (!t || !isDeleted(t) || !m) continue
    if (k.live) {
      const by = t.get('deletedBy')
      if (!m.deletedAt) host.change(k.id, (x) => ({ ...x, deletedAt: Date.now(), updatedAt: Date.now(), updatedBy: typeof by === 'string' ? by : x.updatedBy }))
      keep(k.id, k.said, k.pages.split(','), k.links.split(','), false)
    } else if (!m.deletedAt) {
      // the document was taken out of the trash
      softDeleteThing(doc, m.updatedBy, k.id, false)
      const f = factNow(k.id)
      if (f) write(m, saying(f), m.updatedBy)
    }
  }
}
