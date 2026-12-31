import { create } from 'zustand'
import { tr } from '@/i18n'
import { openEar } from '@/model/ai'
import { setDraft, useChat, type Clip } from '@/model/chat'
import { Hearing } from '@/model/chatHear'
import { uid } from '@/model/ops'
import { Resample } from '@/model/soundFilter'
import { soundType } from '../doc/add'
import tap from './tap.worklet.ts?worker&url'

/*
 * Speaking into the chat: records, and writes down what is said meanwhile. The recording waits with the draft
 * until it is sent; if nothing can be written down, it is there all the same.
 */

/** asking: for the microphone · on: records · ending: the last words are written down */
type Voice = { state: '' | 'asking' | 'on' | 'ending'; seconds: number; /** how loud it was, the newest last (0 to 1) */ wave: number[]; /** what stood in the field before */ before: string; said: string; /** what was heard last and may still change */ open: string; error: '' | 'microphone' | 'words' }
const calm: Voice = { state: '', seconds: 0, wave: [], before: '', said: '', open: '', error: '' }
export const useVoice = create<Voice>(() => calm)
const { getState: now, setState: set } = useVoice

/** so many bars are kept for the picture of a recording */
const BARS = 40
let finish: ((keep: boolean) => Promise<void>) | undefined

const joined = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(' ')
export const spokenText = ({ before, said }: Voice) => joined(before, said)

export async function startVoice() {
  if (now().state) return
  set({ ...calm, state: 'asking', before: useChat.getState().draft.text })
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } })
  } catch {
    return set({ state: '', error: 'microphone' })
  }
  const [mime, end] = soundType(), chunks: Blob[] = [], began = new Date(), wave: number[] = []
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64_000 })
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const hearing = new Hearing(openEar(), (said, open) => set({ said, open }))
  const audio = new AudioContext(), filter = new Resample(audio.sampleRate)
  let samples = 0, loudest = 0
  const hear = ({ data }: MessageEvent<Float32Array>) => {
    samples += data.length
    loudest = Math.max(loudest, Math.min(1, Math.sqrt(data.reduce((n, x) => n + x * x, 0) / data.length) * 6))
    // a copy: the filter uses its own again
    hearing.push(filter.push(data).slice())
  }
  try {
    await audio.audioWorklet.addModule(tap)
    const node = new AudioWorkletNode(audio, 'tap'), silent = audio.createGain()
    node.port.onmessage = hear
    silent.gain.value = 0
    // it is only asked for sound if it leads somewhere
    audio.createMediaStreamSource(stream).connect(node).connect(silent).connect(audio.destination)
  } catch (err) {
    // recorded all the same
    console.warn('voice', err)
    set({ error: 'words' })
  }
  const timer = setInterval(() => {
    wave.push(loudest)
    loudest = 0
    set({ seconds: samples / audio.sampleRate || (Date.now() - began.getTime()) / 1000, wave: wave.slice(-120) })
  }, 100)
  // the screen may not go off: iPhones stop recording then
  const lock = await navigator.wakeLock?.request('screen').catch(() => null)
  finish = async (keep) => {
    finish = undefined
    clearInterval(timer)
    const seconds = now().seconds
    set({ state: 'ending' })
    await new Promise((done) => {
      rec.onstop = done
      rec.stop()
    })
    stream.getTracks().forEach((t) => t.stop())
    void audio.close()
    void lock?.release()
    if (!keep) return set(calm)
    const heard = await hearing.end().catch((err) => void console.warn('voice', err))
    const type = (rec.mimeType || mime || 'audio/webm').split(';')[0], p = (n: number) => String(n).padStart(2, '0')
    const day = `${began.getFullYear()}-${p(began.getMonth() + 1)}-${p(began.getDate())}`
    const file = new File(chunks, tr('docAdd.recording-file', { day, time: `${p(began.getHours())}.${p(began.getMinutes())}`, end }), { type })
    const clip: Clip = { id: uid(), file, seconds, url: URL.createObjectURL(file), wave: bars(wave), began, ...(heard?.parts.length ? { heard } : {}) }
    setDraft({ text: spokenText(now()), clips: [...useChat.getState().draft.clips, clip] })
    set({ ...calm, error: heard ? '' : 'words' })
  }
  rec.start(1000)
  set({ state: 'on' })
}
/** `keep`: false throws it away, with what was written down of it. */
export const stopVoice = async (keep: boolean) => finish?.(keep)

function bars(wave: number[]) {
  if (wave.length <= BARS) return wave
  return Array.from({ length: BARS }, (_, i) => Math.max(...wave.slice(Math.floor((i * wave.length) / BARS), Math.floor(((i + 1) * wave.length) / BARS))))
}
