import { areaIds, mayWrite } from '../../model/areas/rights'
import { tr } from '../../i18n'
import { dropPatch, originalsIn } from '../../model/copies'
import { answerMaker, circleOf, docKind, hasPicture, isPicture, notMaker, TAKEN, turnPatch, type Media, type MediaLink, type MediaPatch, type Shape } from '../../model/media'
import { isSheet, ratioOf, type Corners } from '../../model/paperFit'
import { uid } from '../../model/ids'
import { addPhoto, resolveWho } from '../../model/ops'
import { labelPatch, labelsOn, mediaUse, unlabelPatch } from '../../model/mediaLabels'
import { joinPatches, partPatches, stackAround } from '../../model/stacks'
import { orgCategories, parseGeo } from '../../model/places'
import { KIND } from '../../model/schema'
import { renamed, sayVoice, voicesOf } from '../../model/voices'
import { transcriptText } from '../../model/transcript'
import { medium, nameOf, ref } from '../describe'
import { geo, spot } from '../given'
import { areaOfMedia } from '../permissions'
import { action, addMedia, ApiError, bad, media, mediaName, need, thing, type Context } from '../run'
import { linkClear, linkNew } from './links'
import { guessesFor } from './read'
import { approx, id, list, maybe, moment, number, object, oneOf, text, whole, yes, type Of } from '../schema'

/* Photos, videos, documents, tables and recordings. */

const round = number('Percent', 0, 100)
const shows = maybe(
  list(
    object({
      id: id('Id of the person, organisation, place, event or thing.'),
      circle: maybe(object({ x: round, y: round, r: number('Radius in percent of the width.', 0.1, 100) }, 'Where the person is: middle and radius, in percent of the picture as it is shown.')),
      rect: maybe(object({ x: round, y: round, w: number('Width in percent.', 0.1, 100), h: number('Height in percent.', 0.1, 100) }, 'Where something else is.')),
    }),
    'Who or what is on it or belongs to it. Only name people you were told about: never guess who somebody is by their looks.',
    100,
  ),
)
const about = {
  title: maybe(text('Title.', { maxLength: 500 })),
  isNote: maybe(yes('Texts: true for a note (a yellow sheet, standing apart from the files), false for a document. For a note on a file, person or anything else use add_note.')),
  taken: maybe(moment('When it was taken, written or recorded.')),
  takenApprox: maybe(approx('For "taken".')),
  geo: maybe(geo),
  shows,
  labels: maybe(list(id('Id of a label.'), 'Labels to add, only from get_options (those with "media" or "file" in usedFor).', 50)),
  labelsBy: maybe(text('Who decided on the labels: the name of the AI model, like "claude-opus". Leave out when a person said it; with "ai" that name is used.', { minLength: 1, maxLength: 60 })),
  madeBy: maybe(list(id('Id of a person or organisation.'), 'Who took, filmed, spoke or wrote it: the people whose words it holds.', 20)),
  transcriptOf: maybe(id('Id of the recording or video this text is the transcript of. Links the two, also later when the recording is added.')),
  ai: maybe(text('Your own name, such as "Claude", if you are an AI and wrote this down. Only documents name you, nothing else in the address book does.', { minLength: 1, maxLength: 60 })),
}
type About = { [K in keyof typeof about]?: Of<(typeof about)[K]> }

function patchOf(c: Context, i: About, m?: Media, file?: { name: string; mime: string }): MediaPatch {
  const links: MediaLink[] = (i.shows ?? []).map((s) => {
    thing(c, s.id, 'read', [KIND.person, KIND.org, KIND.place, KIND.event, KIND.task, KIND.topic])
    const known = m?.links.find((l) => resolveWho(c.doc, l.thing) === s.id), shape: Shape | undefined = s.circle ? circleOf({ t: 'circle', ...s.circle }) : s.rect ? { t: 'rect', ...s.rect } : known?.shape
    return { ...known, id: known?.id ?? uid(), thing: s.id, ...(shape ? { shape } : {}) }
  })
  for (const x of i.madeBy ?? []) thing(c, x, 'read', [KIND.person, KIND.org])
  const dates = m?.props.dates ?? [], old = dates.find((d) => d.label === TAKEN)
  const taken = i.taken || i.takenApprox ? { ...(old ?? { id: uid(), label: TAKEN }), value: i.taken ?? old?.value ?? '', ...(i.takenApprox !== undefined ? { approx: i.takenApprox } : {}) } : undefined
  const all = i.labels?.length ? orgCategories(c.doc) : [], use = mediaUse(m ?? file!)
  for (const x of i.labels ?? []) if (!all.some((l) => l.id === x && l.uses.includes(use))) throw bad(`No label "${x}" for this. get_options lists them.`)
  const by = i.labelsBy ?? i.ai
  let labelled: Pick<Media, 'props'> = m ?? { props: {} }
  for (const x of i.labels ?? []) labelled = { props: { ...labelled.props, ...labelPatch(labelled as Media, c.user, x, by).props } as Media['props'] }
  const { labels, auto, labelsOff } = labelled.props
  return {
    by: c.user,
    props: {
      ...(i.labels?.length ? { ...(by ? { auto } : { labels, ...(m?.props.labelsOff ? { labelsOff: labelsOff ?? [] } : {}) }) } : {}),
      ...(i.title ? { title: i.title.trim() } : {}),
      ...(i.isNote !== undefined ? { sticky: i.isNote || null } : {}),
      ...(i.geo ? { geo: spot(i.geo) } : {}),
      ...(taken ? { dates: [...dates.filter((d) => d !== old), taken] } : {}),
      ...(i.madeBy ? { madeBy: i.madeBy } : {}),
      ...(i.ai ? { madeWith: i.ai.trim() } : {}),
      ...(i.transcriptOf ? { transcriptOf: i.transcriptOf } : {}),
    },
    ...(links.length ? { links } : {}),
  }
}
const written = async (c: Context, x: string) => {
  const m = await media(c, x, 'write')
  if (!m.props.written && !/^text\/(plain|markdown)$/.test(m.mime)) throw bad('Only text files can be written in')
  return m
}
const textNow = async (c: Context, m: Media) => {
  const parts = await c.library.text(m.id)
  if (parts) return parts.map((p) => p.text).join('\n')
  const file = await c.library.data(m, 'original')
  return file ? new TextDecoder().decode(file.data) : ''
}

const MIMES = ['text/markdown', 'text/plain', 'text/csv', 'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/webm', 'video/mp4'] as const
const MAX_FILE = 5_000_000
const transcript = {
  ...list(
    object({
      text: text('What was said, word for word.', { minLength: 1, maxLength: 100_000 }),
      speaker: maybe(text('Who said it: their name if it is known, else "Person 1", "Person 2".', { minLength: 1, maxLength: 200 })),
      start: maybe(number('Second it begins at.', 0, 1_000_000)),
      end: maybe(number('Second it ends at.', 0, 1_000_000)),
    }),
    'The transcript, one part for every change of speaker. Tell the speakers apart if several people talk. Leave out times you do not know.',
    5000,
  ),
  minItems: 1,
}
/** An area whoever asks may put something into. */
function writable(c: Context, x: string) {
  if (!areaIds(c.doc).includes(x)) throw new ApiError('missing', `No area with id "${x}" that you are in. list_areas gives all of them.`)
  if (!mayWrite(c.doc, x)) throw new ApiError('permission', `You can only read in the area "${x}".`)
  return x
}
/** Whether it can have a transcript. */
async function recording(c: Context, x: string) {
  const m = await media(c, x, 'read')
  if (!/^(audio|video)\//.test(m.mime)) throw bad('Only recordings and videos have a transcript. Give the text of a document as "text".')
  return m
}
/** Keeps a transcript as a document of its own that belongs to a recording. */
async function transcribed(c: Context, m: Media, parts: Of<typeof transcript>, ai?: string) {
  need(c, 'files.write', 'files.read')
  const { madeBy, dates } = m.props, raw = transcriptText(parts)
  const said = await addMedia(c, { name: 'Transkript.md', mime: 'text/markdown', data: new TextEncoder().encode(raw), props: { transcriptOf: m.id, ...(madeBy ? { madeBy } : {}), ...(dates ? { dates } : {}), ...(ai?.trim() ? { madeWith: ai.trim() } : {}) }, links: m.links.map((l) => ({ id: uid(), thing: l.thing })) })
  return { said, names: await linkNew(c, said, raw) }
}

/** One of several originals; the first one goes by "first". */
function original(m: Media, which: string) {
  const all = originalsIn(m), it = all.find((o) => (o.id || 'first') === which)
  if (!it) throw new ApiError('missing', 'No original with that id')
  if (all.length < 2) throw bad('It is the last original: delete the whole entry instead')
  return it
}

export const mediaActions = [
  action({
    name: 'add_file',
    title: 'api.add-file',
    about: 'Puts a document, photo or recording into the library: as text (a transcript or protocol of what you were told, notes, a table as CSV) or as base64, up to 5 MB. Always do this first, before you add anything you were told or given, then name it as the source of everything you take from it. If you have the recording itself and it is not over 5 MB, add that with its transcript (which becomes a document of its own, linked with it); if it is bigger or you only have the words, add the transcript alone as a Markdown document: when the recording is added later, name it as transcriptOf. Never shorten or improve what was said. Name who is in it (shows), who said or wrote it (madeBy), when (taken), and yourself (ai). In a text, everybody and everything whose whole name stands there is linked by itself, the words stay as they are; for what is "unclear", and for those you create later, use link_text.',
    effect: 'add',
    needs: [],
    input: object({ name: text('File name with ending, like "Brief.pdf".', { minLength: 1, maxLength: 300 }), type: oneOf(MIMES, 'What kind of file.'), text: maybe(text('What is in it, for text files.', { maxLength: 1_500_000 })), base64: maybe(text('The file, for all others.', { maxLength: 7_000_000 })), transcript: maybe(transcript), areas: maybe(list(id('Id of an area, from list_areas.'), 'The areas it goes to: only their people see it. Left out: the areas of whom or what it shows, a transcript where its recording is, else only your own area.', 20)), ...about }),
    run: async (c, i) => {
      const area = areaOfMedia({ name: i.name, mime: i.type })
      need(c, `${area}.write`, `${area}.read`)
      if ((i.text === undefined) === (i.base64 === undefined)) throw bad('Give either "text" or "base64"')
      let data: Uint8Array
      try {
        data = i.text !== undefined ? new TextEncoder().encode(i.text) : Uint8Array.from(atob(i.base64!.replace(/\s/g, '')), (x) => x.charCodeAt(0))
      } catch {
        throw bad('"base64" is not valid')
      }
      if (!data.length) throw bad('The file is empty')
      if (data.length > MAX_FILE) throw bad('The file is bigger than 5 MB. The person can add it in the app.')
      if (i.transcript && !/^(audio|video)\//.test(i.type)) throw bad('Only recordings and videos have a "transcript". Give the text of a document as "text".')
      if (i.transcriptOf) await recording(c, i.transcriptOf)
      // written down by an AI: the words are somebody's all the same
      const patch = patchOf(c, i.ai && !i.madeBy ? { ...i, madeBy: [c.user] } : i, undefined, { name: i.name, mime: i.type })
      // like in the app: whoever adds a picture has probably made it, which they are asked
      const maybeBy = !patch.props?.madeBy && hasPicture({ name: i.name, mime: i.type }) ? { maybeBy: [c.user] } : {}
      const m = await addMedia(c, { name: i.name, mime: i.type, data, props: { ...patch.props, ...maybeBy, ...(i.areas?.length ? { areas: [...new Set(i.areas)].map((x) => writable(c, x)) } : {}) } as Media['props'], links: (patch.links ?? []) as MediaLink[] })
      const said = i.transcript && (await transcribed(c, m, i.transcript, i.ai))
      return { ...medium(c, m, true), ...(said ? { transcript: said.said.id, ...said.names } : i.text !== undefined ? await linkNew(c, m, i.text) : {}) }
    },
  }),
  action({
    name: 'add_transcript',
    title: 'api.add-transcript',
    about: 'Adds the transcript of a recording or video that is in the library already, with who said what: a document of its own, linked with the recording.',
    effect: 'add',
    needs: [],
    input: object({ id: id('Id of the recording or video.'), transcript, ai: about.ai }),
    run: async (c, i) => {
      const m = await recording(c, i.id)
      const { said, names } = await transcribed(c, m, i.transcript, i.ai)
      return { ...medium(c, said, true), parts: i.transcript.length, ...names }
    },
  }),
  action({
    name: 'name_speaker',
    title: 'api.name-speaker',
    about: 'Says whose voice one of the "speakers" of a recording or video is (get_media lists them); its transcripts and the people on it follow. Only name somebody the person named or who says who they are in it. Without "person" and "nobody" the name is taken away again.',
    effect: 'change',
    needs: ['files.write', 'files.read'],
    input: object({ id: id('Id of the recording or video.'), speaker: whole('Number of the speaker.', 1, 1000), person: maybe(id('Id of the person.')), nobody: maybe(yes('It is nobody one wants to name.')) }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'write'), voices = voicesOf(m, (x) => resolveWho(c.doc, x)), v = voices.find((x) => x.n.includes(i.speaker - 1))
      if (!v) throw new ApiError('missing', 'No speaker with that number')
      if (i.person && i.nobody) throw bad('Give either "person" or "nobody"')
      if (i.person) thing(c, i.person, 'read', [KIND.person])
      const out = await c.library.change(m.id, sayVoice(m, c.user, v, i.person ?? (i.nobody ? '' : null)))
      const name = i.person ? nameOf(c, i.person) : tr('voices.numbered', { n: v.n[0] + 1 })
      for (const t of await c.library.all()) {
        if (t.props.transcriptOf !== m.id || t.deletedAt || t.purged) continue
        const now = await textNow(c, t), places = renamed(now, voices, v.n, v.who ? [v.who, nameOf(c, v.who)] : [], name, i.person)
        if (places.length) await c.library.write(t.id, places.reduce((text, p) => text.slice(0, p.from) + p.insert + text.slice(p.to), now))
      }
      return medium(c, out, true)
    },
  }),
  action({
    name: 'change_media',
    title: 'api.change-media',
    about: 'Changes what is known about a photo, video or file: title, date, position, labels, who is on it, who made it; or turns a picture. The file itself never changes. "shows" and "labels" add to those already named.',
    effect: 'change',
    needs: [],
    input: object({ id: id('Id of the photo or file.'), ...about, makerIs: maybe(oneOf(['right', 'wrong'], 'Answers whether those in "maybeMadeBy" made it. Only when the person said so. If somebody else did, give madeBy instead. Every answer changes what is suggested for the others: for several in a row give madeBy or notMadeBy.')), notMadeBy: maybe(list(id('Id of a person or organisation.'), 'Who did not make it, as the person said. They are not suggested for it again, and less for others like it.', 20)), turn: maybe(oneOf(['90', '180', '270'], 'Turn the picture further by so many degrees clockwise.')) }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'write')
      if (i.transcriptOf) await recording(c, i.transcriptOf)
      if (i.makerIs && i.madeBy) throw bad('Give either "madeBy" or "makerIs"')
      if (i.notMadeBy && (i.makerIs || i.notMadeBy.some((x) => i.madeBy?.includes(x)))) throw bad('Give "notMadeBy" without "makerIs", and nobody in both lists')
      for (const x of i.notMadeBy ?? []) thing(c, x, 'read', [KIND.person, KIND.org])
      const guess = i.makerIs && !m.props.madeBy?.length ? (await guessesFor(c)).get(m.id) : undefined
      if (i.makerIs && !guess) throw bad('There is no open question who made it')
      let out = await c.library.change(m.id, patchOf(c, i, m))
      if (guess) out = await c.library.change(m.id, answerMaker(m, c.user, i.makerIs === 'right', guess.by))
      if (i.notMadeBy) out = await c.library.change(m.id, notMaker(out, c.user, i.notMadeBy))
      if (i.turn) {
        if (!isPicture(m)) throw bad('Only pictures can be turned')
        out = await c.library.change(m.id, turnPatch(m, c.user, Number(i.turn)))
      }
      return medium(c, out, true)
    },
  }),
  action({
    name: 'change_stack',
    title: 'api.change-stack',
    about: 'Says that photos belong on one stack with a photo, or that they do not, whatever they look like. Nothing is merged or deleted, and it can be said the other way round again.',
    effect: 'change',
    needs: ['photos.write', 'photos.read'],
    input: object({ id: id('Id of a photo.'), others: list(id('Id of another photo.'), 'The other photos.', 200), belong: yes('True: they belong together. False: this photo does not belong with them.') }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'write'), others: Media[] = []
      for (const x of i.others) if (x !== m.id) others.push(await media(c, x, 'write'))
      if (!others.length) throw bad('Name at least one other photo')
      if (![m, ...others].every(isPicture)) throw bad('Only photos can lie on a stack')
      for (const [x, change] of i.belong ? joinPatches(c.user, [m, ...others]) : partPatches(c.user, m, others)) await c.library.change(x, change)
      return { id: m.id, stack: stackAround((await c.library.all()).find((x) => x.id === m.id)!, await c.library.all()).map((x) => x.id) }
    },
  }),
  action({
    name: 'remove_original',
    title: 'api.remove-original',
    about: 'A file that was added several times is one entry with several identical originals ("originals" of get_media). This deletes one of them; the contents stay, as the last one can never be deleted.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of the photo or file.'), original: id('"original" from get_media.'), keepName: maybe(yes('Keeps its name as a note on the file.')) }),
    preview: async (c, i) => {
      const m = await media(c, i.id, 'delete')
      return `Deletes the original "${original(m, i.original).name}" of "${mediaName(m)}"; ${originalsIn(m).length - 1} identical left`
    },
    run: async (c, i) => {
      const m = await media(c, i.id, 'delete'), it = original(m, i.original), now = await c.library.change(m.id, dropPatch(m, it.id, c.user, Date.now())!)
      if (i.keepName) await addMedia(c, { name: 'Notiz.md', mime: 'text/markdown', data: new TextEncoder().encode(tr('originals.was-called', { name: it.name })), props: { comment: { on: m.id }, madeBy: [c.user] }, links: [] })
      return medium(c, now, true)
    },
  }),
  action({
    name: 'remove_from_media',
    title: 'api.remove-from-media',
    about: 'Takes something off a photo or file: somebody who is on it, a label, or its title, date, position or makers.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of the photo or file.'), what: text('The "link" id from get_media of who or what is on it, the id of a label it has, or one of: title, dates, geo, madeBy, ai, transcriptOf.', { minLength: 1 }) }),
    preview: async (c, i) => {
      const m = await media(c, i.id, 'delete')
      return `Takes ${taken(c, m, i.what)} off "${mediaName(m)}"`
    },
    run: async (c, i) => {
      const m = await media(c, i.id, 'delete')
      taken(c, m, i.what)
      return medium(c, await c.library.change(m.id, PROPS.includes(i.what) ? { by: c.user, props: { [i.what === 'ai' ? 'madeWith' : i.what]: null } } : labelsOn(c.doc, m).some((l) => l.id === i.what) ? unlabelPatch(m, c.user, i.what) : { by: c.user, links: [{ id: i.what, gone: true }] }), true)
    },
  }),
  action({
    name: 'write_text',
    title: 'api.write-text',
    about: 'Adds text at the end of a text of the library (Markdown, plain or CSV). What it clearly names is linked, as with add_file.',
    effect: 'change',
    needs: ['files.write', 'files.read'],
    input: object({ id: id('Id of the text file.'), text: text('What to add, on a new line.', { minLength: 1, maxLength: 500_000 }) }),
    run: async (c, i) => {
      const m = await written(c, i.id), now = await textNow(c, m), before = now ? `${now.replace(/\n$/, '')}\n` : '', all = before + i.text
      await c.library.write(m.id, all)
      return { id: m.id, characters: all.length, ...(docKind(m) === 'text' ? await linkClear(c, m, all, before.length) : {}) }
    },
  }),
  action({
    name: 'replace_text',
    title: 'api.replace-text',
    about: 'Replaces the whole text of a text file of the library, or one passage of it. What it said before stays among its versions (get_media, "versions").',
    effect: 'danger',
    needs: ['files.write', 'files.read', 'files.delete'],
    input: object({ id: id('Id of the text file.'), text: text('The new text.', { maxLength: 1_500_000 }), instead: maybe(text('Only replace this passage; it must be in the text exactly once.', { minLength: 1, maxLength: 200_000 })) }),
    preview: async (c, i) => {
      const m = await written(c, i.id)
      return i.instead ? `Replaces "${i.instead.slice(0, 200)}" with "${i.text.slice(0, 200)}" in "${mediaName(m)}"` : `Replaces the whole text of "${mediaName(m)}" (${(await textNow(c, m)).length} characters)`
    },
    run: async (c, i) => {
      const m = await written(c, i.id), now = await textNow(c, m)
      if (i.instead && now.split(i.instead).length !== 2) throw bad('The passage is not in the text exactly once')
      const all = i.instead ? now.split(i.instead).join(i.text) : i.text
      await c.library.write(m.id, all)
      return { id: m.id, characters: all.length }
    },
  }),
  action({
    name: 'set_portrait',
    title: 'api.set-portrait',
    about: 'Makes a photo of the library the profile picture of a person or organisation, cut out around where they are on it.',
    effect: 'change',
    needs: ['portraits.write', 'photos.read'],
    input: object({ id: id('Id of the person or organisation.'), media: id('Id of the photo.') }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'read', [KIND.person, KIND.org]), m = await media(c, i.media, 'read')
      if (!isPicture(m) || !m.ready) throw bad('That is no picture')
      if (['wait', 'client'].includes(m.preview) && !/^image\/(jpeg|webp)$/.test(m.mime)) throw bad('No device has made its preview yet. That happens by itself as soon as somebody has the app open; try again then')
      const mine = m.links.find((l) => resolveWho(c.doc, l.thing) === i.id), at = mine?.shape?.t === 'circle' ? mine.shape : undefined
      if (!mine) {
        need(c, 'photos.write')
        await c.library.change(m.id, { by: c.user, links: [{ id: uid(), thing: i.id }] })
      }
      const cut = await c.library.cut(m, at)
      addPhoto(c.doc, c.user, t, cut, { media: m.id, spot: [at ? [at.x, at.y, at.r].map((n) => n.toFixed(1)).join(',') : m.props.edits?.turn ? ',,' : '', m.props.edits?.turn].filter(Boolean).join(',') })
      return { ...ref(c, i.id), portrait: cut }
    },
  }),
  action({
    name: 'set_map_sheet',
    title: 'api.set-map-sheet',
    about: 'Lays a picture or PDF of a map onto the big map, by at least three spots whose real position is known; or hides it there.',
    effect: 'change',
    needs: ['maps.write', 'maps.read'],
    input: object({ id: id('Id of the picture or PDF.'), points: maybe({ ...list(object({ x: round, y: round, geo }), 'Spots in the picture (percent) and where they are.', 50), minItems: 3 }), page: maybe(whole('Page of a PDF.', 1, 10_000)), hidden: maybe(yes('Do not show it on the big map.')) }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'read')
      if (!i.points && !m.props.sheet) throw bad('"points" are missing')
      const points = i.points?.map(({ x, y, geo: g }) => ({ x, y, at: parseGeo(spot(g))! }))
      return medium(c, await c.library.change(m.id, { by: c.user, props: { ...(points ? { sheet: { ...m.props.sheet, points, auto: undefined, ...(i.page ? { page: i.page } : {}) } } : {}), ...(i.hidden !== undefined ? { sheetOff: i.hidden || null } : {}) } }), true)
    },
  }),
  action({
    name: 'remove_map_sheet',
    title: 'api.remove-map-sheet',
    about: 'Takes a picture off the big map and forgets where it lay. The picture stays in the library.',
    effect: 'danger',
    needs: ['maps.delete', 'maps.read'],
    input: object({ id: id('Id of the picture or PDF.') }),
    preview: async (c, i) => `Takes "${mediaName(await media(c, i.id, 'read'))}" off the map`,
    run: async (c, i) => {
      const m = await media(c, i.id, 'read')
      return medium(c, await c.library.change(m.id, { by: c.user, props: { sheet: null } }), true)
    },
  }),
  action({
    name: 'set_paper',
    title: 'api.set-paper',
    about: 'Says where a sheet of paper (letter, bill, receipt) lies in a photo, by its four corners. The app then shows only the sheet, flat and without shadows; the photo stays as it is. It mostly finds the sheet by itself: get_media gives it as "paper".',
    effect: 'change',
    needs: ['photos.write', 'photos.read'],
    input: object({ id: id('Id of the photo.'), corners: { ...list(object({ x: round, y: round }), 'The corners of the sheet in percent of the photo as it is shown, in the order of reading: top left, top right, bottom right, bottom left.', 4), minItems: 4 } }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'write'), corners = i.corners.map(({ x, y }) => [x, y]) as Corners, w = m.w ?? 1, h = m.h ?? 1
      if (!isPicture(m)) throw bad('That is no picture')
      if (!isSheet(corners, w / h)) throw bad('These corners make no sheet. Give them as top left, top right, bottom right, bottom left.')
      return medium(c, await c.library.change(m.id, { by: c.user, props: { paper: { corners, ratio: ratioOf({ corners }, w, h) }, paperOff: null, pieceBy: null } }), true)
    },
  }),
  action({
    name: 'change_paper_photos',
    title: 'api.change-paper-photos',
    about: 'Says that several photos show parts of one sheet of paper (a long receipt, a letter taken from close by), or that they do not. An open app then puts them together and shows the whole sheet; the photos stay as they are. It mostly does so by itself: get_media gives the photos of a sheet as "paperPhotos".',
    effect: 'change',
    needs: ['photos.write', 'photos.read'],
    input: object({ ids: { ...list(id('Id of a photo.'), 'The photos.', 14), minItems: 2 }, belong: yes('True: they show one sheet. False: each stands for itself again, and they are not put together by themselves any more.') }),
    run: async (c, i) => {
      const all: Media[] = []
      for (const x of new Set(i.ids)) all.push(await media(c, x, 'write'))
      if (all.length < 2 || !all.every(isPicture)) throw bad('Name at least two photos')
      const ids = all.map((m) => m.id)
      for (const [n, m] of all.entries()) await c.library.change(m.id, { by: c.user, props: i.belong ? { pieceOff: null, ...(n ? {} : { pieceWith: ids.slice(1) }) } : { piece: null, pieceWith: null, pieceOff: true } })
      return { ids, belong: i.belong }
    },
  }),
  action({
    name: 'remove_paper',
    title: 'api.remove-paper',
    about: 'Says that a photo shows no sheet of paper: it is shown whole again, and not looked at for one any more.',
    effect: 'danger',
    needs: ['photos.delete', 'photos.read'],
    input: object({ id: id('Id of the photo.') }),
    preview: async (c, i) => `Takes the crop off "${mediaName(await media(c, i.id, 'delete'))}"`,
    run: async (c, i) => {
      const m = await media(c, i.id, 'delete')
      return medium(c, await c.library.change(m.id, { by: c.user, props: { paper: null, paperOff: true, piece: null, pieceOff: true } }), true)
    },
  }),
]

const PROPS = ['title', 'dates', 'geo', 'madeBy', 'ai', 'transcriptOf']
function taken(c: Context, m: Media, what: string): string {
  if (PROPS.includes(what)) return what
  const label = labelsOn(c.doc, m).find((x) => x.id === what)
  if (label) return `the label "${label.label}"`
  const l = m.links.find((x) => x.id === what)
  if (!l) throw new ApiError('missing', 'Nothing like that on it')
  return nameOf(c, resolveWho(c.doc, l.thing)) || 'somebody'
}
