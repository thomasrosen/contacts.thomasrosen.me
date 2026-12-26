import { markText, newMark } from '../../model/writtenText'
import type { CommentSpot, Media } from '../../model/media'
import { whoName } from '../../model/ops'
import { filled, iso } from '../describe'
import { action, ApiError, bad, media, mediaName, need, thing, type Context } from '../run'
import { id, maybe, number, object, text, whole } from '../schema'
import type { Verb } from '../permissions'

/* Comments on files and on everything else, also on a spot of them (model/comments.ts). */

/** Whether what it is on may be read or changed: a comment is as private as that. */
async function target(c: Context, on: string, verb: Verb): Promise<Media | undefined> {
  if ((await c.library.all()).some((m) => m.id === on && !m.purged)) return media(c, on, verb)
  thing(c, on, verb)
}
async function comment(c: Context, x: string, verb: Verb) {
  const m = (await c.library.all()).find((y) => y.id === x && y.props.comment && !y.purged && !y.deletedAt)
  if (!m) throw new ApiError('missing', `No comment with id "${x}". get_comments lists them.`)
  await target(c, m.props.comment!.on, verb)
  return m
}
const textOf = async (c: Context, m: Media) => ((await c.library.text(m.id)) ?? []).map((p) => p.text).join('\n')
/** A comment with who wrote it, when and on which spot. */
async function described(c: Context, m: Media) {
  const { start, x, y, page, mark, prop } = m.props.comment!
  return filled({ id: m.id, text: await textOf(c, m), by: whoName(c.doc, m.createdBy), written: iso(m.createdAt), second: start, x, y, page, field: prop, inText: mark && markText(mark) })
}

export const comments = [
  action({
    name: 'get_comments',
    title: 'api.get-comments',
    about: 'All comments on a photo, video, recording, document, table, or on a person, event or anything else, with the spot each is on. In a text "inText" is the sign that stands there: leave those signs where they are when you change a text.',
    effect: 'read',
    needs: [],
    input: object({ on: id('Id of the file, person, event or whatever they are on.') }),
    run: async (c, i) => {
      await target(c, i.on, 'read')
      const all = (await c.library.all()).filter((m) => m.props.comment?.on === i.on && !m.deletedAt && !m.purged).sort((a, b) => a.createdAt - b.createdAt)
      return { comments: await Promise.all(all.map((m) => described(c, m))) }
    },
  }),
  action({
    name: 'add_comment',
    title: 'api.add-comment',
    about: 'Writes a comment on something, or on a spot of it: a second of a recording or video, a point of a picture, video or PDF page, a passage of a text.',
    effect: 'add',
    needs: [],
    input: object({
      on: id('Id of the file, person, event or whatever it is on.'),
      text: text('The comment.', { minLength: 1, maxLength: 20_000 }),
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
      const spot: CommentSpot = filled({ on: i.on, start: i.second, x: i.x, y: i.y, page: i.page, prop: i.field }) as CommentSpot
      if (i.after !== undefined) {
        if (!m?.props.written) throw bad('Only texts have passages')
        const now = await textOf(c, m)
        if (now.split(i.after).length !== 2) throw bad('The passage is not in the text exactly once')
        spot.mark = newMark()
        const at = now.indexOf(i.after) + i.after.length
        await c.library.write(m.id, now.slice(0, at) + markText(spot.mark) + now.slice(at))
      }
      return described(c, await c.library.add({ name: 'Kommentar.md', mime: 'text/markdown', data: new TextEncoder().encode(i.text.trim()), props: { comment: spot, madeBy: [c.user] }, links: [] }))
    },
  }),
  action({
    name: 'change_comment',
    title: 'api.change-comment',
    about: 'Changes what a comment says. What it said before is kept.',
    effect: 'change',
    needs: [],
    input: object({ id: id('Id of the comment.'), text: text('The new text.', { minLength: 1, maxLength: 20_000 }) }),
    run: async (c, i) => {
      const m = await comment(c, i.id, 'write')
      await c.library.write(m.id, i.text.trim())
      return described(c, m)
    },
  }),
  action({
    name: 'remove_comment',
    title: 'api.remove-comment',
    about: 'Removes a comment, and its sign from the text it stands in.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of the comment.') }),
    preview: async (c, i) => {
      const m = await comment(c, i.id, 'delete'), on = (await c.library.all()).find((x) => x.id === m.props.comment!.on)
      return `Removes the comment "${(await textOf(c, m)).slice(0, 200)}"${on ? ` on "${mediaName(on)}"` : ''}`
    },
    run: async (c, i) => {
      const m = await comment(c, i.id, 'delete'), { on, mark } = m.props.comment!
      const at = mark && (await c.library.all()).find((x) => x.id === on)
      if (at && mark) {
        need(c, 'files.write')
        await c.library.write(on, (await textOf(c, at)).replace(markText(mark), ''))
      }
      await c.library.change(m.id, { by: c.user, deleted: true })
      return { id: m.id, removed: true }
    },
  }),
]
