import { linkedName, linkedNow, mediaPage } from '../../model/facts'
import { fileNames, foundIn, isSure, wordsFor } from '../../model/textFind'
import { markText, newMark, withoutMark, withoutMarks } from '../../model/writtenText'
import { isNote, type CommentSpot, type Media } from '../../model/media'
import { addProp, getThing, liveThings, propsOf, propValue, removeProp, setProp, whoName } from '../../model/ops'
import { groupOf } from '../../model/areas/copies'
import type { YProp, YThing } from '../../model/schema'
import { filled, iso, nameOf } from '../describe'
import { action, addMedia, ApiError, bad, media, mediaName, need, sees, thing, type Context } from '../run'
import { id, maybe, number, object, text, whole } from '../schema'
import type { Verb } from '../permissions'

/* Notes on files and on everything else, also on a spot of them (model/comments.ts, model/notes.ts). */

/** Whether what it is on may be read or changed: a note is as private as that. */
async function target(c: Context, on: string, verb: Verb): Promise<Media | undefined> {
  if ((await c.library.all()).some((m) => m.id === on && !m.purged)) return media(c, on, verb)
  thing(c, on, verb)
}
/** A note by its id: one on a file, field or spot (`m`), or one of a person, event, place ... (`t`, `p`). */
async function note(c: Context, x: string, verb: Verb): Promise<{ m: Media } | { on: string; t: YThing; p: YProp; entry: string }> {
  const m = (await c.library.all()).find((y) => y.id === x && y.props.comment && !y.purged && !y.deletedAt)
  if (m) {
    await target(c, m.props.comment!.on, verb)
    return { m }
  }
  for (const [on, t] of liveThings(c.doc)) for (const [id, p] of propsOf(t, 'note')) if (id === x || groupOf(id, p) === x) return { on, t: thing(c, on, verb), p, entry: id }
  throw new ApiError('missing', `No note with id "${x}". get_notes lists them.`)
}
const textOf = async (c: Context, m: Media) => ((await c.library.text(m.id)) ?? []).map((p) => p.text).join('\n')
/** A note with who wrote it, when and on which spot. */
async function described(c: Context, m: Media) {
  const { start, x, y, page, mark, prop } = m.props.comment!
  return filled({ id: m.id, text: await textOf(c, m), by: whoName(c.doc, m.createdBy), written: iso(m.createdAt), second: start, x, y, page, field: prop, inText: mark && markText(mark) })
}
/** One the address book keeps too: it does not have the signs of mentions, its document does. */
const own = async (c: Context, id: string, p: YProp) => filled({ id, text: await ownText(c, id, p), by: whoName(c.doc, p.get('createdBy')), written: iso(p.get('createdAt')), day: p.get('day') })

async function ownText(c: Context, id: string, p: YProp) {
  // one that moved into another area goes on with the document it had
  const all = await c.library.all(), at = (x: string) => all.find((m) => m.id === x && m.props.noteOf), m = at(id) ?? at(groupOf(id, p)), raw = m && (await textOf(c, m)), said = propValue(p)
  return raw && withoutMarks(raw, (x) => linkedName(c.doc, x)) === said ? raw : said
}

export const notes = [
  action({
    name: 'get_mentions',
    title: 'api.get-mentions',
    about: 'All documents and notes in which somebody or something is mentioned by its id (`@{ID}` or `@{ID|words}` in the text), and pictures, videos and PDFs in which its name, phone number or email address can be read ("read": true). Facts that name it: list with kind "fact" and about.',
    effect: 'read',
    needs: [],
    input: object({ id: id('Id of the person, organisation, event, place, thing or file.') }),
    run: async (c, i) => {
      const all = new Map((await c.library.all()).map((m) => [m.id, m])), found = new Set((await c.library.mentions()).filter((x) => x.thing === i.id || linkedNow(c.doc, x.thing) === i.id).map((x) => x.media)), out = []
      for (const x of found) {
        const m = all.get(x), on = m?.props.comment?.on ?? m?.props.noteOf
        if (!m || m.deletedAt || m.purged) continue
        // as private as what it is on
        if (m.props.comment ? !(await target(c, m.props.comment.on, 'read').then(() => true, () => false)) : !sees(c, m)) continue
        out.push(filled({ id: m.id, name: mediaName(m), isNote: isNote(m), on, text: (await textOf(c, m)).slice(0, 2000) }))
      }
      // the same where it can only be read
      const page = all.has(i.id) ? mediaPage(i.id) : i.id, files = fileNames([...all.values()].filter((m) => sees(c, m)))
      const title = files.find((f) => f.id === i.id)?.title, open = getThing(c.doc, i.id)
      if (open) thing(c, i.id, 'read')
      const maybe = new Set([...(open || title ? await c.library.reading(wordsFor(c.doc, i.id, title)) : []), ...[...all.values()].filter((m) => Object.values(m.props.means ?? {}).some((ids) => ids.includes(page))).map((m) => m.id)])
      for (const x of maybe) {
        const m = all.get(x)
        if (!m || found.has(x) || x === i.id || m.props.written || m.deletedAt || m.purged || !sees(c, m)) continue
        const words = foundIn(c.doc, m, (await c.library.text(x)) ?? [], files).filter((f) => isSure(f) && f.ids.includes(page))
        if (words.length) out.push(filled({ id: m.id, name: mediaName(m), read: true, text: [...new Set(words.map((f) => f.words))].join(', ') }))
      }
      return { mentions: out }
    },
  }),
  action({
    name: 'get_notes',
    title: 'api.get-notes',
    about: 'All notes on a photo, video, recording, document, table, or on a person, event, place, connection or anything else, with the spot each is on. In a text "inText" is the sign that stands there: leave those signs where they are when you change a text.',
    effect: 'read',
    needs: [],
    input: object({ on: id('Id of the file, person, event or whatever they are on.') }),
    run: async (c, i) => {
      const file = await target(c, i.on, 'read'), t = file ? undefined : thing(c, i.on, 'read')
      const all = (await c.library.all()).filter((m) => m.props.comment?.on === i.on && !m.deletedAt && !m.purged).sort((a, b) => a.createdAt - b.createdAt)
      return { notes: [...(await Promise.all(propsOf(t, 'note').map(([id, p]) => own(c, id, p)))), ...(await Promise.all(all.map((m) => described(c, m))))] }
    },
  }),
  action({
    name: 'add_note',
    title: 'api.add-note',
    about: 'Writes a note on something, or on a spot of it: a second of a recording or video, a point of a picture, video or PDF page, a passage of a text, a field of a person. A note on nothing: add_file with isNote.',
    effect: 'add',
    needs: [],
    input: object({
      on: id('Id of the file, person, event or whatever it is on.'),
      text: text('The note, Markdown.', { minLength: 1, maxLength: 20_000 }),
      second: maybe(number('Second of a recording or video.', 0, 1_000_000)),
      x: maybe(number('Point in a picture, video or page: percent from the left. Needs "y".', 0, 100)),
      y: maybe(number('Percent from the top.', 0, 100)),
      page: maybe(whole('Page of a PDF, from 1.', 1, 100_000)),
      after: maybe(text('Text documents: the passage it belongs to, word for word; it must be in the text exactly once.', { minLength: 1, maxLength: 10_000 })),
      field: maybe(id('Of a person, event or such: the field it is on.')),
    }),
    run: async (c, i) => {
      const m = await target(c, i.on, 'write'), kind = m?.mime.split('/')[0]
      if (i.second !== undefined && !['audio', 'video'].includes(kind ?? '')) throw bad('Only recordings and videos have a "second"')
      if ((i.x === undefined) !== (i.y === undefined)) throw bad('Give both "x" and "y"')
      if (i.x !== undefined && !m) throw bad('Only pictures, videos and PDFs have points')
      if (!m && i.after !== undefined) throw bad('Only texts have passages')
      if (!m && !i.field) {
        const t = thing(c, i.on, 'write'), id = addProp(c.doc, c.user, t, 'note', { value: i.text.trim(), text: true })
        return own(c, id, propsOf(t, 'note').find(([x]) => x === id)![1])
      }
      const spot: CommentSpot = filled({ on: i.on, start: i.second, x: i.x, y: i.y, page: i.page, prop: i.field }) as CommentSpot
      if (i.after !== undefined) {
        if (!m?.props.written) throw bad('Only texts have passages')
        const now = await textOf(c, m)
        if (now.split(i.after).length !== 2) throw bad('The passage is not in the text exactly once')
        spot.mark = newMark()
        const at = now.indexOf(i.after) + i.after.length
        await c.library.write(m.id, now.slice(0, at) + markText(spot.mark) + now.slice(at))
      }
      return described(c, await addMedia(c, { name: 'Notiz.md', mime: 'text/markdown', data: new TextEncoder().encode(i.text.trim()), props: { comment: spot, madeBy: [c.user] }, links: [] }))
    },
  }),
  action({
    name: 'change_note',
    title: 'api.change-note',
    about: 'Changes what a note says. What it said before is kept.',
    effect: 'change',
    needs: [],
    input: object({ id: id('Id of the note.'), text: text('The new text.', { minLength: 1, maxLength: 20_000 }) }),
    run: async (c, i) => {
      const n = await note(c, i.id, 'write')
      if ('p' in n) {
        setProp(c.doc, c.user, n.t, n.entry, 'value', i.text.trim())
        return own(c, n.entry, n.p)
      }
      await c.library.write(n.m.id, i.text.trim())
      return described(c, n.m)
    },
  }),
  action({
    name: 'remove_note',
    title: 'api.remove-note',
    about: 'Removes a note, and its sign from the text it stands in.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of the note.') }),
    preview: async (c, i) => {
      const n = await note(c, i.id, 'delete'), said = ('p' in n ? propValue(n.p) : await textOf(c, n.m)).slice(0, 200)
      const on = 'p' in n ? nameOf(c, n.on) : (await c.library.all()).find((x) => x.id === n.m.props.comment!.on)
      return `Removes the note "${said}"${on ? ` on "${typeof on === 'string' ? on : mediaName(on)}"` : ''}`
    },
    run: async (c, i) => {
      const n = await note(c, i.id, 'delete')
      if ('p' in n) {
        removeProp(c.doc, c.user, n.t, n.entry)
        return { id: i.id, removed: true }
      }
      const { m } = n, { on, mark } = m.props.comment!
      const at = mark && (await c.library.all()).find((x) => x.id === on)
      if (at && mark) {
        need(c, 'files.write')
        await c.library.write(on, withoutMark(await textOf(c, at), mark))
      }
      await c.library.change(m.id, { by: c.user, deleted: true })
      return { id: m.id, removed: true }
    },
  }),
]
