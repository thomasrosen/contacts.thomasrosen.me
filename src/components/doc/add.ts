import { tr } from '@/i18n'
import { create } from 'zustand'
import type { GuideKind } from '@/model/guide'
import { labelForGuide } from '@/model/documents'
import { addFile, expectFiles, mediaOf } from '@/model/mediaStore'
import { addText } from '@/model/mediaText'
import { uid } from '@/model/ops'
import { DOC_KINDS, docKind } from '@/model/media'
import { lookNow, setLook, useUi } from '@/state/ui'
import { showPhoto } from '../photo/open'
import { useAsMarkdown } from './writing'

/* New documents: files, an empty text, a recording. `things`: who or what they belong to. */

const links = (things: string[]) => things.map((thing) => ({ id: uid(), thing }))
const into = (areas?: string[]) => (areas?.length ? { areas } : {})
/** What was just added is not left out among the files. */
export function unhide(ids: string[]) {
  const { kinds } = lookNow('files'), added = ids.flatMap((id) => mediaOf(id) ?? []).map(docKind)
  if (added.some((k) => !kinds.includes(k))) setLook('files', { kinds: DOC_KINDS.filter((k) => kinds.includes(k) || added.includes(k)) }, false)
}
/** Opens one that was just added. */
export function openNew(id: string) {
  unhide([id])
  showPhoto(id, { list: [id] })
}

/** `areas`: where they go; not said: where those things are, else only to whoever adds them (src/model/areas/files.ts). */
export async function addDocuments(files: File[], user: string, things: string[] = [], areas?: string[]): Promise<string[]> {
  const ids: string[] = []
  expectFiles(files.length)
  for (const f of files) {
    try {
      ids.push(await addFile(f, user, links(things), into(areas)))
    } catch (err) {
      console.error(f.name, err)
    }
    expectFiles(-1)
  }
  return ids
}
export function pickFiles(accept = ''): Promise<File[]> {
  return new Promise((done) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = accept
    input.onchange = () => done([...(input.files ?? [])])
    input.oncancel = () => done([])
    input.click()
  })
}
export async function pickDocuments(user: string, things: string[] = [], areas?: string[]) {
  const ids = await addDocuments(await pickFiles(), user, things, areas)
  showAdded(ids, things)
}
/** One is opened; of several, all files. */
export function showAdded(ids: string[], things: string[]) {
  if (ids.length === 1) return openNew(ids[0])
  if (!ids.length || things.length) return
  unhide(ids)
  useUi.getState().set({ mainView: 'files', page: null, fileScroll: 0 })
}
export async function newText(user: string, things: string[] = [], areas?: string[]) {
  openNew(await addText({ name: tr('docAdd.text-file'), by: user, props: into(areas), links: links(things) }))
}

/** An empty text with the label of a recipe or of instructions: how it is written is free (guide.ts). */
export async function newGuide(kind: GuideKind, user: string, things: string[] = [], areas?: string[]) {
  const id = await addText({ name: kind === 'recipe' ? tr('docAdd.recipe-file') : tr('docAdd.howto-file'), by: user, props: { labels: [labelForGuide(kind)], ...into(areas) }, links: links(things) })
  useAsMarkdown.setState({ id })
  openNew(id)
}

// ---------------------------------------------------------------- recording

type Recording = { state: '' | 'asking' | 'on' | 'paused' | 'saving'; seconds: number; level: number; error: string }
export const useRecording = create<Recording>(() => ({ state: '', seconds: 0, level: 0, error: '' }))
const set = useRecording.setState

// iPhones only play what they know; Firefox records nothing else than the last ones
const TYPES: [mime: string, end: string][] = [['audio/mp4', 'm4a'], ['audio/webm;codecs=opus', 'webm'], ['audio/ogg;codecs=opus', 'ogg']]
/** What this browser can record in. */
export const soundType = () => TYPES.find(([t]) => MediaRecorder.isTypeSupported(t)) ?? (['', 'webm'] as const)
let recorder: MediaRecorder | null = null
let finish: ((keep: boolean) => void) | null = null

export async function newRecording(user: string, things: string[] = [], areas?: string[]) {
  if (useRecording.getState().state) return
  set({ state: 'asking', seconds: 0, level: 0, error: '' })
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } })
  } catch {
    return set({ state: '', error: tr('docAdd.no-microphone') })
  }
  const [mime, end] = soundType()
  const chunks: Blob[] = [], began = new Date()
  const rec = (recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64_000 }))
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  // how loud it is, to see that it hears something
  const audio = new AudioContext(), ear = audio.createAnalyser(), heard = new Float32Array(1024)
  ear.fftSize = 1024
  audio.createMediaStreamSource(stream).connect(ear)
  let seconds = 0, last = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    if (rec.state === 'recording') seconds += (now - last) / 1000
    last = now
    ear.getFloatTimeDomainData(heard)
    set({ seconds, level: rec.state === 'recording' ? Math.min(1, Math.sqrt(heard.reduce((n, x) => n + x * x, 0) / heard.length) * 6) : 0 })
  }, 100)
  // the screen may not go off: iPhones stop recording then
  const lock = await navigator.wakeLock?.request('screen').catch(() => null)
  finish = (keep) => {
    finish = null
    clearInterval(timer)
    set({ state: keep ? 'saving' : '' })
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      void audio.close()
      void lock?.release()
      recorder = null
      if (keep) {
        const p = (n: number) => String(n).padStart(2, '0')
        const day = `${began.getFullYear()}-${p(began.getMonth() + 1)}-${p(began.getDate())}`, time = `${p(began.getHours())}:${p(began.getMinutes())}`
        const type = (rec.mimeType || mime || 'audio/webm').split(';')[0]
        const id = await addFile(new File(chunks, tr('docAdd.recording-file', { day, time: time.replace(':', '.'), end }), { type }), user, links(things), { ...into(areas), seconds: Math.round(seconds * 10) / 10, title: tr('docAdd.recording-title', { time }), dates: [{ id: uid(), label: tr('common.taken'), value: `${day}T${time}` }] }, { fresh: true })
        openNew(id)
      }
      set({ state: '' })
    }
    rec.stop()
  }
  rec.start(1000)
  set({ state: 'on' })
}
export const stopRecording = (keep: boolean) => finish?.(keep)
export function pauseRecording() {
  if (!recorder) return
  if (recorder.state === 'recording') recorder.pause()
  else recorder.resume()
  set({ state: recorder.state === 'recording' ? 'on' : 'paused' })
}
