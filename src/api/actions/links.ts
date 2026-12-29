import { factDate, isDateId, plainDate } from '../../model/factDates'
import { factPlace } from '../../model/factPlaces'
import { linkedName, mediaIn } from '../../model/facts'
import { makeNeeds, newNeeds } from '../../model/ingredients'
import { docKind, type Media } from '../../model/media'
import { guideLabel } from '../../model/mediaLabels'
import { guideLabels } from '../../model/places'
import { getThing } from '../../model/ops'
import { fold } from '../../model/text'
import { fileNames, foundIn, isSure, linkSource, whenOn, type Found } from '../../model/textFind'
import type { Permission } from '../permissions'
import { filled } from '../describe'
import { pageOf } from '../given'
import { action, areaOf, bad, media, mediaName, need, sees, type Context } from '../run'
import { id, list, maybe, object, text, yes } from '../schema'

/* What a text names that the address book knows (model/textFind.ts), and linking it there. */

const rawText = async (c: Context, m: Media) => ((await c.library.text(m.id)) ?? []).map((p) => p.text).join('\n')

/** What a file names, as far as it may be seen. */
async function foundBy(c: Context, m: Media, raw: string): Promise<Found[]> {
  const all = await c.library.all(), files = new Map(all.filter((x) => sees(c, x)).map((x) => [x.id, x]))
  const may = (x: string) => {
    const t = getThing(c.doc, x)
    return mediaIn(x) ? files.has(mediaIn(x)) : t ? c.may(`${areaOf(t)}.read` as Permission) : !factPlace(c.doc, x) || c.may('places.read')
  }
  return foundIn(c.doc, m, [{ text: raw }], fileNames([...files.values()])).flatMap((f): Found[] => {
    const ids = (f.maybe ?? f.ids).filter(may)
    // a name that is known, but not to this key
    if (!ids.length && f.kind === 'thing') return []
    return [{ ...f, ids: f.guess ? ids.slice(0, 1) : ids, maybe: ids.length > 1 ? ids : undefined }]
  })
}
const nameFor = async (c: Context) => {
  const all = new Map((await c.library.all()).map((m) => [m.id, m]))
  return (x: string) => (all.has(mediaIn(x)) ? mediaName(all.get(mediaIn(x))!) : linkedName(c.doc, x))
}
const wordsOnce = <T extends { words?: string; id?: string }>(all: T[]) => all.filter((x, i) => all.findIndex((y) => y.words === x.words && y.id === x.id) === i)
/** For an answer: what is clear, what is only likely, and numbers and addresses nobody has. */
async function told(c: Context, found: Found[]) {
  const name = await nameFor(c), written = (x: string) => mediaIn(x) || x
  const open = found.filter((f) => !f.ids.length && (f.kind === 'tel' || f.kind === 'email'))
  return filled({
    unclear: wordsOnce(found.filter((f) => f.guess).map((f) => ({ words: f.words, maybe: (f.maybe ?? f.ids).map((x) => ({ id: written(x), name: name(x) })) }))).slice(0, 50),
    unknown: wordsOnce(open.map((f) => ({ words: f.words, is: f.kind }))).slice(0, 50),
  })
}

/** Links in a text that is written what is clear, from a place on. Gives what it linked and what is left. */
export async function linkClear(c: Context, m: Media, raw: string, from = 0) {
  const found = (await foundBy(c, m, raw)).filter((f) => f.from >= from), sure = found.filter(isSure), name = await nameFor(c)
  if (sure.length) await c.library.write(m.id, linkSource(raw, sure))
  return filled({ linked: wordsOnce(sure.map((f) => ({ words: f.words, id: mediaIn(f.ids[0]) || f.ids[0], name: name(f.ids[0]) }))), ...(await told(c, found)) })
}
/** The same for a text that was just added, unless it was there before or says something else already. */
export async function linkNew(c: Context, m: Media, raw: string) {
  return docKind(m) === 'text' && (await rawText(c, m)) === raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') ? linkClear(c, m, await rawText(c, m)) : {}
}

/** Whom or what words can mean: anything that may be read, a day too. */
async function target(c: Context, x: string): Promise<string> {
  if (/^\d{4}(-\d\d){0,2}$/.test(x)) return plainDate(x, x)
  if (isDateId(x) && factDate(c.doc, x)) return x
  return pageOf(c, x)
}

export const links = [
  action({
    name: 'find_mentions',
    title: 'api.find-mentions',
    about: 'What the text of a file names that the address book knows: people, organisations, places, events, things, other files, dates, times, phone numbers and email addresses. For a picture, video or PDF that is what can be read in it, for a document what is not linked yet. Where it is only likely, "guess" is true.',
    effect: 'read',
    needs: [],
    input: object({ id: id('Id of the photo, video or document.') }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'read'), found = await foundBy(c, m, await rawText(c, m)), name = await nameFor(c)
      return filled({
        id: m.id,
        found: found.map((f) => filled({ words: f.words, is: f.kind, value: f.value, id: f.ids[0] && (mediaIn(f.ids[0]) || f.ids[0]), name: f.ids[0] && name(f.ids[0]), guess: f.guess, maybe: f.maybe?.map((x) => ({ id: mediaIn(x) || x, name: name(x) })) })),
        // a picture that says another time than the one noted for it
        otherTime: m.props.written ? undefined : whenOn(m, found),
      })
    },
  }),
  action({
    name: 'link_text',
    title: 'api.link-text',
    about: 'Links what a document names with the address book: people, organisations, places, events, things, dates and other documents. The words stay exactly as they are. Everything that is clear is linked by itself; answers with what is unclear, which you can give as "links" once you know it. Recommended for every document, also protocols and transcripts, once everybody in it is in the address book. In a picture, video or PDF nothing is written: there "links" says what words read in it mean.',
    effect: 'change',
    needs: [],
    input: object({
      id: id('Id of the document, photo or video.'),
      links: maybe(list(object({ words: text('Words exactly as they stand in the text, like "her brother". All places with them are linked.', { minLength: 1, maxLength: 300 }), ids: list(id('Id of a person, organisation, place, event, thing or file, or a day like "2026-10-04".'), 'Whom or what they mean; empty: nobody and nothing.', 20) }), 'What you know about words in it.', 200)),
      onlyThese: maybe(yes('True: link only what is in "links".')),
      ingredients: maybe(yes('For a recipe or instructions: ingredients and material that are no thing in the address book yet become one first, so that they are linked too.')),
    }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'write'), own = docKind(m) === 'text'
      if (own) need(c, 'files.read', 'files.write')
      const raw = await rawText(c, m), said: Record<string, string[]> = {}
      for (const l of i.links ?? []) said[fold(l.words)] = await Promise.all(l.ids.map((x) => target(c, x)))
      let made: string[] = []
      if (i.ingredients) {
        need(c, 'facts.read', 'facts.write')
        if (!guideLabel(m, guideLabels(c.doc))) throw bad('Only a text with a label of the type "recipe" or "howto" (get_options) has ingredients')
        made = makeNeeds(c.doc, c.user, newNeeds(c.doc, m, [{ text: raw }]))
      }
      const known = { ...m, props: { ...m.props, means: { ...m.props.means, ...said } } }
      const all = await foundBy(c, known, raw), given = new Set(Object.keys(said))
      for (const [words, ids] of Object.entries(said)) if (ids.length && !all.some((f) => fold(f.words) === words)) throw bad(`"${i.links!.find((l) => fold(l.words) === words)!.words}" does not stand in the text, or is linked already`)
      // in a text the link itself says it; only that something is not meant has to be kept
      const keep = Object.entries(said).filter(([, ids]) => !own || !ids.length)
      if (keep.length) await c.library.change(m.id, { by: c.user, props: { means: { ...m.props.means, ...Object.fromEntries(keep) } } })
      // several people meant by the same words
      const found = all.map((f) => (said[fold(f.words)]?.length ? { ...f, ids: said[fold(f.words)] } : f)), sure = found.filter((f) => isSure(f) && (!i.onlyThese || given.has(fold(f.words)))), name = await nameFor(c)
      if (own && sure.length) await c.library.write(m.id, linkSource(raw, sure))
      return { id: m.id, ...(made.length ? { made: made.map((x) => ({ id: x, name: name(x) })) } : {}), linked: wordsOnce(sure.map((f) => ({ words: f.words, id: f.ids.map((x) => mediaIn(x) || x).join(','), name: f.ids.map(name).join(', ') }))), ...(await told(c, found)) }
    },
  }),
]
