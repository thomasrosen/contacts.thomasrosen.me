import type Anthropic from '@anthropic-ai/sdk'
import type * as Y from 'yjs'
import { create } from 'zustand'
import { tr } from '../i18n'
import { stampText, weekdayText } from '../i18n/when'
import { locale } from '../i18n/locale'
import { AiError, askChat, type AiReason } from './ai'
import type { Heard } from './chatHear'
import { chatAt, chatGone } from './chatReady'
import { base64, CHAT_SYSTEM, CHAT_TOOLS, useTool as runTool, type Origin, type Plan } from './chatTools'
import { addFile, flushMedia, mediaOf, patchMedia } from './mediaStore'
import { mediaBlob } from './mediaPictures'
import { addText, mediaTextOf, setText } from './mediaText'
import { displayName, getThing, isDeleted, kindOf, uid } from './ops'
import { KIND } from './schema'
import { findIn, isSure, linkSource } from './textFind'
import { addTranscript } from './transcribe'
import { speakerText, transcriptText } from './transcript'
import { mentionText } from './writtenText'

/*
 * The chat that turns what somebody says, types or photographs into entries.
 *
 * Whatever is sent is stored first: the recording with its transcript, the pictures, and the whole chat as a
 * Markdown document. They are the sources of everything that comes of it (chatTools.ts). Then Claude gets the
 * text and the pictures, never the sound, and does what the MCP server lets it do too, only here on the device
 * and in the name of whoever is signed in. The server (src/server/ai.ts, `chat`) only passes on what is asked.
 *
 * The conversation lives here and not in its window: closing that does not stop it. It is gone when the app is
 * loaded anew; what stays is the document.
 *
 * What was sent to Claude is never changed afterwards, only added to: it checks that (and it is cheaper).
 */

/** A recording that is not sent yet. */
export type Clip = { id: string; file: File; seconds: number; /** where it can be heard */ url: string; /** loudness, 0 to 1 */ wave: number[]; began: Date; heard?: Heard; /** in the library already, though sending failed after that */ stored?: Stored }
export type Picked = { id: string; file: File; url: string; stored?: string }
type Stored = { audio: string; transcript?: string; text: string }
export type Draft = { text: string; clips: Clip[]; pictures: Picked[] }

export type Line = { id: string } & (
  | { kind: 'me'; text: string; clips: string[]; pictures: string[] }
  | { kind: 'claude'; text: string }
  | { kind: 'plan'; plan: Plan }
  /** what was made or changed */
  | { kind: 'done'; ids: string[] }
  | { kind: 'error'; reason: AiReason | 'refused' }
)
/** storing: files are taken in · thinking · looking: reads the address book · writing */
export type Doing = '' | 'storing' | 'thinking' | 'looking' | 'writing'
type Chat = { lines: Line[]; doing: Doing; /** a plan is there and nobody answered it */ asked: boolean; draft: Draft }

const empty = (): Draft => ({ text: '', clips: [], pictures: [] })
export const useChat = create<Chat>(() => ({ lines: [], doing: '', asked: false, draft: empty() }))
const { getState: now, setState: set } = useChat
export const setDraft = (change: Partial<Draft>) => set((s) => ({ draft: { ...s.draft, ...change } }))
const addLine = (l: Line) => set((s) => ({ lines: [...s.lines, l] }))
export const isEmpty = ({ text, clips, pictures }: Draft) => !text.trim() && !clips.length && !pictures.length

/** One conversation with everything that belongs to it. */
type Talk = {
  doc: Y.Doc
  user: string
  began: Date
  messages: Anthropic.MessageParam[]
  /** the server it goes through, from its beginning to its end: what Claude thought is only valid with the same key */
  at: string
  /** the document in which all of it stands */
  chat?: string
  /** recordings and transcripts what is written now is from */
  from: Origin[]
  transcripts: string[]
  mayWrite: boolean
  /** something was written since they last said something */
  wrote: boolean
  /** sends once more what could not be stored */
  again?: () => Promise<void>
  stop: AbortController
}
let talk: Talk | undefined

/** Forgets the conversation; what was stored of it stays. */
export function newChat() {
  talk?.stop.abort()
  talk = undefined
  drop(now().draft)
  set({ lines: [], doing: '', asked: false, draft: empty() })
}
const drop = ({ clips, pictures }: Draft) => [...clips, ...pictures].forEach((x) => URL.revokeObjectURL(x.url))
/** When its window is closed: one that is over is not shown again. */
export function leaveChat() {
  const { lines, doing, asked, draft } = now(), last = lines.at(-1)
  if (!doing && !asked && isEmpty(draft) && last?.kind === 'claude' && lines.some((l) => l.kind === 'done')) newChat()
}
export const stopChat = () => talk?.stop.abort()

// ---------------------------------------------------------------- sending

const two = (n: number) => String(n).padStart(2, '0')
/** "2026-10-04T18:30", as it is by the clock here */
const stamp = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
const taken = (d: Date) => ({ dates: [{ id: uid(), label: tr('common.taken'), value: stamp(d) }] })

/** Whatever is clear in a text becomes a mention. */
const linked = (doc: Y.Doc, text: string, day: Date) => linkSource(text, findIn(doc, text, { day: stamp(day) }).filter(isSure))

/** Stores the recording and what was said in it; gives both. */
async function storeClip({ doc, user }: Talk, c: Clip): Promise<Stored> {
  const audio = await addFile(c.file, user, [], { seconds: Math.round(c.seconds * 10) / 10, title: tr('docAdd.recording-title', { time: stamp(c.began).slice(11) }), ...taken(c.began) }, { fresh: true })
  if (!c.heard?.parts.length) return { audio, text: '' }
  const text = linked(doc, transcriptText(c.heard.parts.map(({ text, start }) => ({ text, start }))), c.began)
  const transcript = await addTranscript(user, mediaOf(audio)!, text, c.heard.by)
  // otherwise a computer at home would write another one (transcribe.ts, saidOpen)
  patchMedia(audio, { by: user, props: { saidBy: 1 } })
  return { audio, transcript, text }
}

/** Stores a picture. Somebody else may have sent the same one just now: then it is theirs, under another id. */
async function storePicture({ user }: Talk, p: Picked): Promise<string> {
  const id = await addFile(p.file, user)
  await flushMedia()
  return mediaOf(id) ? id : addFile(p.file, user)
}

/** Sends what is in the field, or `text` instead of it (an answer by a button; the field stays as it is). */
export async function send(doc: Y.Doc, user: string, text?: string) {
  const draft = text === undefined ? now().draft : { ...empty(), text }
  if (now().doing || isEmpty(draft)) return
  const answers = now().asked, at = new Date()
  const t = (talk ??= { doc, user, at: chatAt(), began: at, messages: [], from: [], transcripts: [], mayWrite: false, wrote: false, stop: new AbortController() })
  t.stop = new AbortController()
  t.mayWrite = answers
  // told about something new: what comes of it is not from the recordings before
  if (t.wrote && !answers) t.from = []
  t.wrote = false
  t.again = undefined
  if (text === undefined) set({ draft: empty() })
  set({ doing: 'storing', asked: false })
  const line: Line = { id: uid(), kind: 'me', text: linked(doc, draft.text.trim(), at), clips: [], pictures: [] }
  try {
    const clips = []
    for (const c of draft.clips) clips.push((c.stored ??= await storeClip(t, c)))
    for (const p of draft.pictures) line.pictures.push((p.stored ??= await storePicture(t, p)))
    line.clips = clips.map((c) => c.audio)
    addLine(line)
    for (const c of clips) {
      t.from.push({ media: c.audio }, ...(c.transcript ? [{ media: c.transcript, text: c.text }] : []))
      if (c.transcript) t.transcripts.push(c.transcript)
    }
    await keepText(t)
    t.messages.push({ role: 'user', content: await toldTo(t, line, at) })
    drop(draft)
  } catch (err) {
    console.error('chat', err)
    // nothing of it is lost: it stands in the field again
    t.again = () => send(doc, user, text)
    if (text === undefined) set({ draft })
    set({ doing: '', asked: answers, lines: [...now().lines.filter((l) => l !== line), { id: uid(), kind: 'error', reason: 'failed' }] })
    return
  }
  await go(t)
}

/** What Claude gets of a message. The day and who it is stand here and not in what is always the same. */
async function toldTo(t: Talk, line: Line & { kind: 'me' }, at: Date): Promise<Anthropic.ContentBlockParam[]> {
  const notes = [`[Written ${weekdayText(at)}, ${stamp(at)}.${t.messages.length ? '' : ` By ${displayName(getThing(t.doc, t.user))}, @{${t.user}}. Language of the app: ${locale}. Id of this chat: ${t.chat}.`}]`]
  if (line.clips.length) notes.push('[Dictated, at least in part.]')
  const content: Anthropic.ContentBlockParam[] = []
  for (const id of line.pictures) {
    const blob = await mediaBlob(mediaOf(id)!, 1600)
    content.push({ type: 'text', text: `[Picture, id ${id}:${blob ? '' : ' it can not be shown'}]` })
    if (blob) content.push({ type: 'image', source: { type: 'base64', media_type: blob.type as Anthropic.Base64ImageSource['media_type'], data: base64(new Uint8Array(await blob.arrayBuffer())) } })
  }
  return [...content, { type: 'text', text: [...notes, line.text].filter(Boolean).join('\n') }]
}

/** Once more, after it did not work. */
export async function retryChat() {
  if (!talk || now().doing) return
  talk.stop = new AbortController()
  set((s) => ({ lines: s.lines.filter((l) => l.kind !== 'error') }))
  await (talk.again?.() ?? go(talk))
}

// ---------------------------------------------------------------- the conversation

/** so many answers in a row; far more than it needs */
const MOST = 60

async function go(t: Talk) {
  const { signal } = t.stop
  // another one was begun meanwhile: it must not write into that
  const mine = () => talk === t
  try {
    for (let i = 0; i < MOST; i++) {
      set({ doing: 'thinking' })
      const res = await ask(t, signal)
      if (!mine()) return
      if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new Stopped(res.stop_reason === 'refusal' ? 'refused' : 'failed')
      t.messages.push({ role: 'assistant', content: res.content })
      const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim()
      if (text) addLine({ id: uid(), kind: 'claude', text })
      if (res.stop_reason !== 'tool_use') break
      // every one needs an answer, also after somebody stopped it
      const results: Anthropic.ToolResultBlockParam[] = []
      let plan: Plan | undefined
      for (const b of res.content) {
        if (b.type !== 'tool_use') continue
        const done = signal.aborted ? { content: 'Not done: the person stopped it.', error: true, wrote: [] } : await doTool(t, b)
        plan ??= done.plan
        results.push({ type: 'tool_result', tool_use_id: b.id, content: done.content, ...(done.error ? { is_error: true } : {}) })
      }
      t.messages.push({ role: 'user', content: results })
      if (!mine()) return
      if (plan) {
        addLine({ id: uid(), kind: 'plan', plan })
        set({ asked: true })
        break
      }
      signal.throwIfAborted()
    }
  } catch (err) {
    if (!mine()) return
    if (!signal.aborted) {
      const reason = err instanceof Stopped || err instanceof AiError ? err.reason : 'failed'
      if (reason === 'failed') console.error('chat', err)
      if (reason === 'unavailable') chatGone()
      addLine({ id: uid(), kind: 'error', reason })
    }
  }
  await keepText(t).catch((err) => console.error('chat', err))
  if (t.wrote) await linkTranscripts(t).catch((err) => console.error('chat', err))
  if (mine()) set({ doing: '' })
}
class Stopped extends Error {
  readonly reason: 'refused' | 'failed'
  constructor(reason: 'refused' | 'failed') {
    super(`Claude stopped: ${reason}`)
    this.reason = reason
  }
}

async function doTool(t: Talk, b: Anthropic.ToolUseBlock) {
  set({ doing: t.mayWrite ? 'writing' : 'looking' })
  const done = await runTool({ doc: t.doc, user: t.user, mayWrite: t.mayWrite, from: [...t.from, { media: t.chat!, text: chatText(t) }] }, b.name, b.input)
  if (done.wrote.length) {
    t.wrote = true
    const ids = done.wrote.filter((id) => shown(t.doc, id))
    // one list for all that comes of one answer
    set((s) => {
      const last = s.lines.at(-1)
      if (last?.kind !== 'done') return ids.length ? { lines: [...s.lines, { id: uid(), kind: 'done', ids: [...new Set(ids)] }] } : {}
      return { lines: [...s.lines.slice(0, -1), { ...last, ids: [...new Set([...last.ids, ...ids])] }] }
    })
  }
  return done
}
/** Connections, categories and files are not listed: they show at those they belong to. */
const SHOWN: string[] = [KIND.person, KIND.org, KIND.event, KIND.place, KIND.fact]
const shown = (doc: Y.Doc, id: string) => {
  const thing = getThing(doc, id)
  return !!thing && !isDeleted(thing) && SHOWN.includes(kindOf(thing))
}

const EPHEMERAL = { cache_control: { type: 'ephemeral' as const } }
/** One answer, whole. Everything up to here stays in Claude's cache for the next one. */
async function ask(t: Talk, signal: AbortSignal): Promise<Anthropic.Message> {
  const { default: Claude } = await import('@anthropic-ai/sdk')
  // the key and which model it is are matters of the server; the SDK only puts the answer together
  const client = new Claude({ apiKey: 'server', dangerouslyAllowBrowser: true, maxRetries: 0, fetch: (_url, init) => askChat(t.at, init!.body as string, init!.signal) })
  // the last message is always one from here: what was said, or what the tools gave
  const content = t.messages.at(-1)!.content as Anthropic.ContentBlockParam[]
  const messages: Anthropic.MessageParam[] = [...t.messages.slice(0, -1), { role: 'user', content: [...content.slice(0, -1), { ...content.at(-1)!, ...EPHEMERAL } as Anthropic.ContentBlockParam] }]
  try {
    return await client.messages.stream({ model: '', max_tokens: 1, system: [{ type: 'text', text: CHAT_SYSTEM, ...EPHEMERAL }], tools: CHAT_TOOLS, messages }, { signal }).finalMessage()
  } catch (err) {
    if (err instanceof Claude.APIConnectionError && err.cause instanceof AiError) throw err.cause
    throw err
  }
}

// ---------------------------------------------------------------- what stays of it

const AI = 'Claude'
/** The whole conversation as Markdown. */
function chatText(t: Talk): string {
  const me = speakerText(displayName(getThing(t.doc, t.user)), t.user)
  const says = (l: Line): string => {
    if (l.kind === 'me') {
      const files = [...l.clips.map((id) => mentionText([id], tr('common.recording'))), ...l.pictures.map((id) => mentionText([id], tr('common.photo')))]
      return `**${me}:** ${[l.text, files.join(', ')].filter(Boolean).join('\n\n')}`
    }
    if (l.kind === 'claude') return `**${AI}:** ${l.text}`
    if (l.kind !== 'plan') return ''
    const { text, items, questions = [] } = l.plan
    const lines = items.map((i) => `- ${i.id && getThing(t.doc, i.id) ? mentionText([i.id], i.name) : i.name}${i.details.length ? `: ${i.details.join(', ')}` : ''}`)
    return [`**${AI}:** ${text}`, lines.join('\n'), questions.join('\n\n')].filter(Boolean).join('\n\n')
  }
  return now().lines.map(says).filter(Boolean).join('\n\n')
}
async function keepText(t: Talk) {
  if (talk !== t) return
  const text = linked(t.doc, chatText(t), t.began)
  if (t.chat) return setText(t.chat, text)
  t.chat = await addText({ name: `Chat ${stamp(t.began).replace('T', ' ').replace(':', '.')}.md`, text, by: t.user, props: { title: tr('chat.document', { at: stampText(t.began) }), madeWith: AI, ...taken(t.began) } })
}
/** Whoever was new when it was spoken is there now. */
async function linkTranscripts(t: Talk) {
  for (const id of t.transcripts) {
    const text = (await mediaTextOf(id))?.parts.map((p) => p.text).join('\n')
    if (!text) continue
    const next = linked(t.doc, text, t.began)
    if (next !== text) await setText(id, next)
  }
}
