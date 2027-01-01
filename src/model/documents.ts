import type * as Y from 'yjs'
import { tr } from '../i18n'
import { commentsOn } from './comments'
import { unzipText } from './unzip'
import { docKind, isCode, isDocument, isNote, sortTime, type Media, type TextPart } from './media'
import { library, linkMedia, mediaOf, mediaWith, onMediaChange, patchMedia, uploadOf } from './mediaStore'
import { mediaFile, videoSource } from './mediaPictures'
import { hasText, loadTexts, onTranscript, partsOf, pullTexts, setWriter, setMediaText, textNow, writtenText } from './mediaText'
import { labelFile } from './photoLook'
import { OCR_VERSION, readPicture } from './ocr'
import { collator, displayName, getThing, isDeleted, kindOf, liveThings, resolveWho, uid, val } from './ops'
import { mediaPage } from './facts'
import { guideIn, guideKind, type GuideKind } from './guide'
import { ALGORITHM, guideLabel, labelPatch } from './mediaLabels'
import { mentioning } from './mentions'
import { guideLabelId, guideLabels } from './places'
import { fileNames, foundIn, isSure, linkSource } from './textFind'
import { naming } from './textLinks'
import { LOCALES } from '../i18n/locale'
import { MONTHS_EVERYWHERE } from '../i18n/when'
import { parseDateParts } from './period'
import { beginning, MOST_READ, piecesOf } from './longText'
import { readPdf } from './pdf'
import { KIND } from './schema'
import type { SourceSpot } from './sources'
import { saidIn } from './transcript'
import { isPlain, marksOut, MAX_WRITTEN, mentionsIn, readPlain, withoutMarks } from './writtenText'
import { studyTable } from './tableFile'
import { fold } from './text'
import { nearest, type Near } from './onScreen'
import { WAVE_MOST, waveOf, waveOfLarge } from './wave'

/*
 * The documents among the files: PDFs, tables, texts and recordings. They are entries of the
 * library like photos (media.ts); here is what is read in them, on the device and by itself:
 * their text (searched, and the spot of a statement is found in it), the people named there, and
 * which of them are alike.
 */

/** What is not a document: pictures and films. */
export const photos = (trash = false): Media[] => (trash ? library().trash : library().live).filter((m) => !isDocument(m))
/** Every file, pictures and films as well, but no notes. */
export const files = (trash = false): Media[] => (trash ? library().trash : library().live).filter((m) => !isNote(m))
/** Every note there is, also those on a spot of something; without those on something that is in the trash. */
export function notes(trash = false): Media[] {
  const { live, trash: old, comments, gone } = library()
  if (trash) return [...old.filter(isNote), ...gone].sort((a, b) => sortTime(b) - sortTime(a))
  const there = (id: string) => {
    const t = book && getThing(book, id)
    return !mediaOf(id)?.deletedAt && !(t && isDeleted(t))
  }
  return [...live.filter((m) => isNote(m) && (!m.props.noteOf || there(m.props.noteOf))), ...comments.filter((m) => there(m.props.comment!.on))].sort((a, b) => sortTime(b) - sortTime(a))
}
export const documents = (trash = false): Media[] => (trash ? library().trash : library().live).filter(isDocument)
/** Linked with something, mentioning it, or naming it in what can be read there: also pictures and videos, where they do not show it. */
export function documentsWith(doc: Y.Doc, thing: string) {
  const shown = mediaWith(doc, thing), shows = new Set(shown.map((m) => m.id))
  return [...new Set([...shown.filter(isDocument), ...naming(doc, thing).filter((m) => !isNote(m) && (isDocument(m) || !shows.has(m.id)))])]
}
/** Documents that show or mention a file, or say that they are from it; also pictures in which its title can be read. */
export const documentsShowing = (doc: Y.Doc, media: string) => naming(doc, mediaPage(media)).filter((m) => !isNote(m) && !m.props.fact)
/** Notes somewhere else that mention something. */
export const notesNaming = (doc: Y.Doc, thing: string) => mentioning(doc, thing).filter((m) => isNote(m) && m.props.noteOf !== thing && m.props.comment?.on !== thing)
let book: Y.Doc | undefined
/** The address book that says what labels mean and whom notes are on. */
export const setBook = (doc: Y.Doc) => void (book = doc)
const kindBy = (m: Media) => (book ? guideLabel(m, guideLabels(book)) : undefined)
/** The label a new recipe or new instructions get. */
export const labelForGuide = (kind: GuideKind) => guideLabelId(book!, kind)
/** What a note is on: a name, those of two for a connection. */
export function noteOn(m: Media) {
  const t = book && m.props.noteOf ? getThing(book, m.props.noteOf) : undefined
  return !t ? '' : kindOf(t) === KIND.link ? ['from', 'to'].map((k) => displayName(getThing(book!, val(t, k)))).join(' – ') : displayName(t)
}
/** Whether a text can be read as a recipe at all. */
const plain = (m: Media) => docKind(m) === 'text' && !isCode(m) && !isNote(m) && !m.props.transcriptOf && !m.props.fact
/** What stands in it; a text in pieces is longer than any recipe. */
const whole = (m: Media) => {
  const parts = textNow(m.id)?.parts ?? []
  return parts.length > 1 ? undefined : (parts[0]?.text ?? '')
}
/** A text with a label for recipes or instructions, read as one. */
export function guideOf(m: Media) {
  const kind = kindBy(m), text = kind && plain(m) ? whole(m) : undefined
  return text !== undefined ? guideIn(text, kind!) : undefined
}
/** Everything with a label for recipes, by name: also a photo or PDF of one, if somebody gave it that. */
export const recipes = (trash = false): Media[] => files(trash).filter((m) => kindBy(m) === 'recipe').map((m) => ({ m, title: givenTitle(m) })).sort((a, b) => collator.compare(a.title, b.title)).map((x) => x.m)
/** What a text says it is without having the label: written so by another app, or before the label decided. Whoever took it off meant it. */
function unlabelled(m: Media) {
  const kind = plain(m) && !m.deletedAt && !kindBy(m) ? guideKind(whole(m) ?? '') : undefined
  return kind && !m.props.labelsOff?.some((id) => guideLabels(book!).get(id) === kind) ? kind : undefined
}
/** What it is called, without falling back on the name of its file: that is none to sort by. */
export function givenTitle(m: Media): string {
  if (m.props.fact && !m.props.title) return tr('docs.fact')
  const noted = m.props.title ? '' : noteOn(m)
  if (noted) return tr('docs.note-on', { title: noted })
  const on = m.props.comment && mediaOf(m.props.comment.on)
  if (m.props.comment && !m.props.title) {
    const t = !on && book ? getThing(book, m.props.comment.on) : undefined, title = on ? docTitle(on) : t ? displayName(t) : ''
    return title ? tr('docs.note-on', { title }) : tr('common.note')
  }
  const of = !m.props.title && m.props.transcriptOf ? mediaOf(m.props.transcriptOf) : undefined
  return m.props.title || (of ? tr('docs.transcript-of', { title: docTitle(of) }) : guideOf(m)?.title || '')
}
export const docTitle = (m: Media): string => givenTitle(m) || m.name.replace(/\.[a-z0-9]{1,5}$/i, '') || m.name
/** A text as it leaves the app: exactly as it is kept, with what the notes in it say in their signs. Not in tables, where that would tear the cells apart. */
export function exported(m: Media): string | undefined {
  const text = ['text', 'table'].includes(docKind(m)) ? writtenText(m.id) : undefined
  if (text === undefined || docKind(m) === 'table') return text
  const says = new Map(commentsOn(m.id).map((c) => [c.at.mark, c.text]))
  return marksOut(text, (mark) => says.get(mark))
}
/** What was said in a recording or video, written down as documents of their own. */
export const transcriptsOf = (id: string) => library().live.filter((m) => m.props.transcriptOf === id).sort((a, b) => a.createdAt - b.createdAt)

// ---------------------------------------------------------------- names in a text

const flat = (s: string) => ` ${fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ')} `

/** People and organisations whose name is written in a text. One word alone says nothing about who is meant, except of organisations. */
export function namesIn(doc: Y.Doc, text: string): { people: string[]; orgs: string[] } {
  const all = flat(text), people: string[] = [], orgs: string[] = []
  if (all.length < 5) return { people, orgs }
  for (const [id, t] of liveThings(doc, KIND.person)) {
    const given = flat(val(t, 'givenName')), family = flat(val(t, 'familyName')), full = flat(displayName(t))
    if (full.trim().includes(' ') && all.includes(full)) people.push(id)
    else if (given.trim() && family.trim() && all.includes(given) && all.includes(family)) {
      // "Thomas Maria Rosen", "Rosen Thomas"
      const between = (a: string, b: string) => {
        for (let i = all.indexOf(a); i >= 0; i = all.indexOf(a, i + 1)) {
          const rest = all.slice(i + a.length - 1), j = rest.indexOf(b)
          if (j >= 0 && rest.slice(0, j).trim().split(' ').filter(Boolean).length <= 2) return true
        }
        return false
      }
      if (between(given, family) || all.includes(family + given.trimStart())) people.push(id)
    }
  }
  for (const [id, t] of liveThings(doc, KIND.org)) {
    const name = flat(displayName(t))
    if (name.trim().length >= 4 && all.includes(name)) orgs.push(id)
  }
  return { people, orgs }
}
/** What a file says at its beginning, up to so many letters. */
const startOf = (id: string, most: number) => withoutMarks(beginning(textNow(id)?.parts ?? [], most))
/** Whoever is named after this is not looked for. */
const NAMES_IN = 500_000
/** More names than this: a list, which is about nobody in particular. */
const MANY = 8
function linkNamed(doc: Y.Doc, user: string, id: string, text: string) {
  const m = mediaOf(id), { people } = namesIn(doc, text)
  if (!m || people.length > MANY) return
  for (const thing of people) if (!m.links.some((l) => resolveWho(doc, l.thing) === thing) && !m.props.notOn?.includes(thing)) linkMedia(id, user, { id: uid(), thing })
}
/** It has nothing to do with somebody named in it. */
export const notOn = (m: Media, user: string, thing: string) => patchMedia(m.id, { by: user, props: { notOn: [...new Set([...(m.props.notOn ?? []), thing])] } })

// ---------------------------------------------------------------- reading

/** A whole text for the search, in pieces. */
const found = (text: string): TextPart[] => (text.trim() ? piecesOf(text.slice(0, MOST_READ)).filter((p) => p.trim()).map((p) => ({ text: p })) : [])
/** Until 1.26 the server kept only the beginning of long PDFs: about so much of them, as JSON. */
const WAS_CUT = [800_000, 900_000], cuts = new WeakMap<TextPart[], boolean>()
function wasCut(m: Media) {
  const parts = docKind(m) === 'pdf' && (m.props.pages ?? 0) > 1 ? partsOf(m.id)?.parts : undefined
  if (!parts?.length || (parts.at(-1)!.page ?? 0) >= m.props.pages!) return false
  let was = cuts.get(parts)
  if (was === undefined) {
    const size = JSON.stringify(parts).length
    cuts.set(parts, (was = size > WAS_CUT[0] && size <= WAS_CUT[1]))
  }
  return was
}
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
/** Word and OpenOffice files are packed XML. */
async function officeText(m: Media, file: Blob): Promise<string | null> {
  const [name, part, block] = /\.docx$/i.test(m.name) ? ['word/document.xml', 't', 'p'] : /\.odt$/i.test(m.name) ? ['content.xml', '', 'p'] : []
  if (!name) return null
  const inside = (await unzipText(file, name)).find((f) => f.name === name)
  if (!inside) return null
  return [...xml(inside.text).getElementsByTagNameNS('*', block!)].map((p) => (part ? [...p.getElementsByTagNameNS('*', part)].map((t) => t.textContent).join('') : p.textContent)).join('\n')
}

/** What a file says; null: nothing that can be read here. */
async function readText(m: Media): Promise<{ by: string; parts: TextPart[]; pages?: number } | null> {
  const kind = docKind(m)
  if (kind === 'pdf') {
    const { pages, parts, scanned } = await readPdf(await mediaFile(m), readPicture)
    return scanned ? null : { by: parts.some((p) => p.at) ? `pdf ${OCR_VERSION}` : 'pdf', parts, pages }
  }
  // what is written in the app is searched as it is now
  if (kind === 'text' && m.props.written) return { by: 'written', parts: [] }
  // a letter takes up to three bytes
  if (kind === 'text' || isPlain(m)) return { by: 'file', parts: found(readPlain(new Uint8Array(await (await mediaFile(m)).slice(0, MOST_READ * 3 + 4).arrayBuffer()), MOST_READ * 3)?.text ?? '') }
  if (kind === 'file') {
    const text = await officeText(m, await mediaFile(m))
    return text === null ? null : { by: 'file', parts: found(text) }
  }
  return null
}

const kinds = ['pdf', 'text', 'file']
/** A table is read too if it is too long to be kept as a text. */
const toRead = (m: Media) => isDocument(m) && !m.deletedAt && (!hasText(m.id) || wasCut(m)) && (kinds.includes(docKind(m)) || (isPlain(m) && !m.props.written && m.size > MAX_WRITTEN)) && (docKind(m) !== 'file' || /\.(docx|odt)$/i.test(m.name))
const toStudy = (m: Media) => docKind(m) === 'table' && !m.deletedAt && !m.props.table
const toHear = (m: Media) => docKind(m) === 'audio' && !m.deletedAt && !m.props.wave && m.size > 0
/** Tried here since the app was opened: not again and again. */
const tried = new Set<string>()
const JOBS = [['study', toStudy], ['hear', toHear], ['read', toRead]] as const
/** What is still to be done with it. */
const jobOf = (m: Media) => JOBS.find(([job, is]) => !tried.has(`${job} ${m.id}`) && is(m))?.[0]
const here = (m: Media) => m.ready || uploadOf(m.id) !== undefined
/** What comes next: the closest to what is on screen, and of those whatever shows on a tile (the sound of a recording, the rows of a table) before the texts, which are read for the search and can be very many. */
export const nextOf = <T extends { id: string }>(list: readonly T[], job: (m: T) => (typeof JOBS)[number][0] | undefined, near?: Near): T | undefined => nearest(list.filter(job), near, (m) => Number(job(m) !== 'read'))
let busy = false

/** Reads whatever nobody read yet, one after the other (`nextOf`), whenever something came. */
export function watchDocuments(doc: Y.Doc, user: string) {
  setWriter(user)
  setBook(doc)
  // a transcript names its people, places, days … from the beginning
  onTranscript((m, text) => linkSource(text, foundIn(doc, m, [{ text }], fileNames(library().live)).filter(isSure)))
  let timer: ReturnType<typeof setTimeout> | undefined, on = true
  const next = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void run(), 1500)
  }
  async function run() {
    if (busy || !on) return
    for (const m of library().live) {
      const kind = unlabelled(m)
      if (kind) patchMedia(m.id, labelPatch(m, user, labelForGuide(kind), ALGORITHM), true)
    }
    const find = () => nextOf(library().live, (m) => (here(m) ? jobOf(m) : undefined))
    if (!find()) return
    busy = true
    try {
      await loadTexts()
      // somebody else may have read it already
      if (navigator.onLine) await pullTexts()
      for (let m = find(); m && on; m = find()) {
        const job = jobOf(m)
        tried.add(`${job} ${m.id}`)
        try {
          if (job === 'study') (await studyTable(doc, user, m)).close()
          else if (job === 'hear') {
            const { wave, seconds } = m.size > WAVE_MOST ? await waveOfLarge(await videoSource(m)) : await waveOf(await mediaFile(m))
            patchMedia(m.id, { by: user, props: { wave, ...(m.props.seconds ? {} : { seconds }) } })
          } else {
            const read = await readText(m)
            if (!read) continue
            await setMediaText(m.id, { by: read.by, parts: read.parts })
            if (read.pages) patchMedia(m.id, { by: user, props: { pages: read.pages } })
            // a PDF is looked at too, once there is a picture of it (faceScan.ts)
            if (docKind(m) !== 'pdf') labelFile(mediaOf(m.id) ?? m, user)
            if (!m.props.noteOf && docKind(m) !== 'table') linkNamed(doc, user, m.id, startOf(m.id, NAMES_IN))
          }
        } catch (err) {
          console.warn(m.name, err)
        }
      }
    } finally {
      busy = false
    }
  }
  next()
  void loadTexts().then(next)
  const off = onMediaChange(next)
  return () => {
    on = false
    clearTimeout(timer)
    off()
  }
}

// ---------------------------------------------------------------- where something is said

/** How a value can be written in a document; dates in every usual way. */
export function writings(value: string): string[] {
  const v = value.trim()
  if (/^(\d{4}|-)-\d\d(-\d\d)?$|^\d{4}-\d\d-\d\d$/.test(v)) {
    const { y, m, d } = parseDateParts(v)
    if (y && m && d) {
      const p = (n: number) => String(n).padStart(2, '0'), months = MONTHS_EVERYWHERE.map((names) => names[m - 1])
      return [`${p(d)}.${p(m)}.${y}`, `${d}.${m}.${y}`, `${p(d)}. ${p(m)}. ${y}`, ...months.flatMap((month) => [`${d}. ${month} ${y}`, `${p(d)}. ${month} ${y}`, `${d}.${month} ${y}`, `${d} ${month} ${y}`, `${month} ${d}, ${y}`]), `${d} de ${months[LOCALES.indexOf('es-ES')]} de ${y}`, ...(d === 1 ? [`1er ${months[LOCALES.indexOf('fr-FR')]} ${y}`] : []), v, `${p(d)}/${p(m)}/${y}`, `${p(d)}.${p(m)}.${String(y).slice(2)}`]
    }
    if (y && m) return [...MONTHS_EVERYWHERE.map((names) => `${names[m - 1]} ${y}`), `${String(m).padStart(2, '0')}/${y}`, `${String(m).padStart(2, '0')}.${y}`]
  }
  const lines = v.split('\n').map((l) => l.trim()).filter((l) => l.length > 2)
  return [v, ...(lines.length > 1 ? lines : [])]
}
/** Letters and digits of a text with where each of them stands in it, so that breaks and dots do not matter. */
function bare(text: string) {
  let out = ''
  const at: number[] = []
  for (let i = 0; i < text.length; i++) for (const c of fold(text[i])) if (/[\p{L}\p{N}]/u.test(c)) (out += c), at.push(i)
  return { out, at }
}
/** The same text with blanks where a mention has its signs: they are no words of it. */
const unsigned = (text: string) => mentionsIn(text).reduceRight((s, m) => (m.words === undefined ? s : s.slice(0, m.from) + ' '.repeat(m.start - m.from) + s.slice(m.start, m.end) + ' '.repeat(m.to - m.end) + s.slice(m.to)), text)
export function findWords(text: string, words: string): { from: number; to: number } | null {
  const t = bare(unsigned(text)), w = bare(words).out
  if (!w) return null
  for (let i = t.out.indexOf(w); i >= 0; i = t.out.indexOf(w, i + 1)) {
    const from = t.at[i], to = t.at[i + w.length - 1] + 1
    // not in the middle of a longer number or word
    if (!/[\p{L}\p{N}]/u.test(text[from - 1] ?? '') && !/[\p{L}\p{N}]/u.test(text[to] ?? '')) return { from, to }
  }
  return null
}
/** Where a file says a value: the words there, with page, place or second. */
export function findValue(id: string, value: string): { words: string; at?: SourceSpot } | null {
  const m = mediaOf(id), spoken = !!m && (!!m.props.transcriptOf || !isDocument(m) || docKind(m) === 'audio')
  const parts = (textNow(id)?.parts ?? transcriptsOf(id).flatMap((t) => textNow(t.id)?.parts ?? [])).map((p) => ({ ...p, text: withoutMarks(p.text) }))
  for (const w of writings(value))
    if (w.length > 1)
      for (const p of parts) {
        const hit = findWords(p.text, w)
        // in a transcript the time stands before what was said
        const said = hit && spoken && p.start === undefined ? saidIn(p.text.slice(0, hit.to)).at(-1)?.start : undefined
        if (hit && said !== undefined) return { words: p.text.slice(hit.from, hit.to), at: { start: said } }
        if (hit) return { words: p.text.slice(hit.from, hit.to), ...(p.page || p.start !== undefined ? { at: { ...(p.page ? { page: p.page } : {}), ...(p.at ? { rects: [p.at] } : {}), ...(p.start !== undefined ? { start: p.start } : {}) } } : {}) }
      }
  return null
}

// ---------------------------------------------------------------- alike

/** Documents with most of the rarer words in common, the closest first. */
export function similarTo(id: string, max = 4): Media[] {
  const list = documents().filter((m) => hasText(m.id) || m.id === id)
  const words = new Map(list.map((m) => [m.id, new Set(flat(startOf(m.id, 60_000)).split(' ').filter((w) => w.length > 3))]))
  const mine = words.get(id)
  if (!mine || mine.size < 8) return []
  const seen = new Map<string, number>()
  for (const w of words.values()) for (const x of w) seen.set(x, (seen.get(x) ?? 0) + 1)
  const weight = (w: string) => Math.log((list.length + 1) / seen.get(w)!)
  const sum = (s: Iterable<string>) => [...s].reduce((n, w) => n + weight(w), 0)
  const own = sum(mine)
  return list
    .filter((m) => m.id !== id)
    .map((m) => {
      const other = words.get(m.id)!
      return { m, score: sum([...other].filter((w) => mine.has(w))) / (Math.sqrt(own * sum(other)) || 1) }
    })
    .filter((x) => x.score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.m)
}

export const isGone = (doc: Y.Doc, id: string) => isDeleted(getThing(doc, id))
