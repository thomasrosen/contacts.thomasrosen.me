import { create } from 'zustand'
import { FILES, type FromWorker, type ToWorker } from './aiLocalFiles'
import { embedText } from './aiTasks'

/*
 * The model on this device: finds similar texts without a connection. 235 MB, so it is only loaded
 * after asking, and only in the installed app. It needs WebGPU (Chrome, Edge, Safari from 26 on).
 */

export const LOCAL_BYTES = Object.values(FILES).reduce((sum, f) => sum + f.size, 0)

const KEY = 'aiLocal'
/** how often in a row the model was started and never answered (the browser ran out of memory) */
const STARTS = 'aiLocalStarts'
const installed = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || ('standalone' in navigator && !!navigator.standalone)

type LocalState = {
  state: 'off' | 'loading' | 'ready'
  /** of the download, 0 to 1 */
  part: number
  error?: boolean
  /** ask now whether to download it */
  offer: boolean
}
export const useAiLocal = create<LocalState>(() => ({ state: globalThis.localStorage?.getItem(KEY) === 'ready' ? 'ready' : 'off', part: 0, offer: false }))
const set = useAiLocal.setState

let can: Promise<boolean> | null = null
/** Whether this device could run it. */
export const localPossible = () =>
  (can ??= (async () => {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<object | null> } }).gpu
    return installed() && !!gpu && !!(await gpu.requestAdapter().catch(() => null))
  })())

/** Asks once, when something would use it for the first time. */
export function offerLocal() {
  if (localStorage.getItem(KEY) || useAiLocal.getState().state !== 'off' || !navigator.onLine) return
  void localPossible().then((yes) => yes && !localStorage.getItem(KEY) && set({ offer: true }))
}
export function closeOffer() {
  if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, 'no')
  set({ offer: false })
}

// ---------------------------------------------------------------- the worker

let worker: Worker | null = null
let idle: ReturnType<typeof setTimeout> | undefined
let nextId = 0
const waiting = new Map<number, { resolve: (v: Float32Array[]) => void; reject: (err: Error) => void }>()

function stop(err = new Error('stopped')) {
  worker?.terminate()
  worker = null
  for (const w of waiting.values()) w.reject(err)
  waiting.clear()
}

function start(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./aiLocal.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if ('part' in data) set({ part: data.part })
    else if ('done' in data) {
      localStorage.setItem(KEY, 'ready')
      localStorage.removeItem(STARTS)
      set({ state: 'ready', part: 1 })
      stop()
    } else if ('vectors' in data) {
      waiting.get(data.id)?.resolve(data.vectors)
      waiting.delete(data.id)
    } else if (data.id === undefined) {
      console.error('ai download', data.error)
      set({ state: 'off', error: true })
      stop()
    } else {
      waiting.get(data.id)?.reject(new Error(data.error))
      waiting.delete(data.id)
      // the browser cleared it to make room
      if (data.error === 'missing') void removeLocal()
    }
  }
  w.onerror = (e) => {
    console.error('ai worker', e.message)
    if (useAiLocal.getState().state === 'loading') set({ state: 'off', error: true })
    stop(new Error('worker'))
  }
  return (worker = w)
}
const send = (m: ToWorker) => start().postMessage(m)

export function downloadLocal() {
  if (useAiLocal.getState().state !== 'off') return
  stop()
  set({ state: 'loading', part: 0, error: false })
  void navigator.storage?.persist?.()
  send({ download: true })
}

/** Also stops a download. */
export async function removeLocal() {
  stop()
  localStorage.setItem(KEY, 'no')
  localStorage.removeItem(STARTS)
  set({ state: 'off', part: 0, error: false })
  await caches.delete('ai-local')
}

/** null: there is no model here, or it does not work. */
export async function localEmbed(items: ({ query: string } | { text: string; title?: string })[], signal?: AbortSignal): Promise<Float32Array[] | null> {
  if (useAiLocal.getState().state !== 'ready') return null
  const starts = Number(localStorage.getItem(STARTS) ?? 0)
  if (starts >= 2 && !worker) return null
  signal?.throwIfAborted()
  if (!worker) localStorage.setItem(STARTS, String(starts + 1))
  clearTimeout(idle)
  try {
    const id = nextId++
    const vectors = await new Promise<Float32Array[]>((resolve, reject) => {
      waiting.set(id, { resolve, reject })
      send({ id, texts: items.map(embedText) })
    })
    localStorage.removeItem(STARTS)
    return vectors
  } catch (err) {
    console.error('ai local', err)
    return null
  } finally {
    // gives the memory back when nothing is asked for a while
    clearTimeout(idle)
    idle = setTimeout(() => !waiting.size && stop(), 60_000)
  }
}
