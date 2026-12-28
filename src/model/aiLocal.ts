import { create } from 'zustand'
import { FACT_FILES, FILES, type FromWorker, type LocalFile, type ToWorker } from './aiLocalFiles'
import { embedText } from './aiTasks'

/*
 * The models on this device. Each is big, so it is only loaded after asking, and only in the
 * installed app.
 * - similarModel: finds similar texts without a connection. It needs WebGPU (Chrome, Edge, Safari from 26 on).
 * - factModel: finds who and what a fact names (factLocal.ts), so that no fact has to go to the cloud. Runs on every device.
 */

export const installed = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || ('standalone' in navigator && !!navigator.standalone)
const hasGpu = async () => {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<object | null> } }).gpu
  return !!gpu && !!(await gpu.requestAdapter().catch(() => null))
}

type LocalState = {
  state: 'off' | 'loading' | 'ready'
  /** of the download, 0 to 1 */
  part: number
  error?: boolean
  /** ask now whether to download it */
  offer: boolean
  /** somebody did not want it */
  refused: boolean
}

const models: { files: Record<string, LocalFile>; ready: () => boolean }[] = []

/** `key`: where this device remembers whether it is there. */
function localModel<T>(key: string, files: Record<string, LocalFile>, makeWorker: () => Worker, fits: () => Promise<boolean> = async () => true) {
  /** how often in a row the model was started and never answered (the browser ran out of memory) */
  const STARTS = `${key}Starts`
  const known = globalThis.localStorage?.getItem(key)
  const use = create<LocalState>(() => ({ state: known === 'ready' ? 'ready' : 'off', part: 0, offer: false, refused: known === 'no' }))
  const set = use.setState
  const isReady = () => use.getState().state === 'ready'
  models.push({ files, ready: isReady })

  let can: Promise<boolean> | null = null
  let worker: Worker | null = null
  let idle: ReturnType<typeof setTimeout> | undefined
  let nextId = 0
  const waiting = new Map<number, { resolve: (v: T[]) => void; reject: (err: Error) => void }>()

  function stop(err = new Error('stopped')) {
    worker?.terminate()
    worker = null
    for (const w of waiting.values()) w.reject(err)
    waiting.clear()
  }

  function start(): Worker {
    if (worker) return worker
    const w = makeWorker()
    w.onmessage = ({ data }: MessageEvent<FromWorker<T>>) => {
      if ('part' in data) set({ part: data.part })
      else if ('done' in data) {
        localStorage.setItem(key, 'ready')
        localStorage.removeItem(STARTS)
        set({ state: 'ready', part: 1 })
        stop()
      } else if ('answers' in data) {
        waiting.get(data.id)?.resolve(data.answers)
        waiting.delete(data.id)
      } else if (data.id === undefined) {
        console.error('ai download', data.error)
        set({ state: 'off', error: true })
        stop()
      } else {
        waiting.get(data.id)?.reject(new Error(data.error))
        waiting.delete(data.id)
        // the browser cleared it to make room
        if (data.error === 'missing') void remove()
      }
    }
    w.onerror = (e) => {
      console.error('ai worker', e.message)
      if (use.getState().state === 'loading') set({ state: 'off', error: true })
      stop(new Error('worker'))
    }
    return (worker = w)
  }
  const send = (m: ToWorker) => start().postMessage(m)

  /** Also stops a download. */
  async function remove() {
    stop()
    localStorage.setItem(key, 'no')
    localStorage.removeItem(STARTS)
    set({ state: 'off', part: 0, error: false, refused: true })
    // what the other one needs as well stays
    const kept = new Set(models.filter((m) => m.ready()).flatMap((m) => Object.values(m.files).map((f) => f.url)))
    const cache = await caches.open('ai-local')
    for (const f of Object.values(files)) if (!kept.has(f.url)) await cache.delete(f.url)
  }

  return {
    use,
    bytes: Object.values(files).reduce((sum, f) => sum + f.size, 0),
    /** Whether this device could run it. */
    possible: () => (can ??= (async () => installed() && (await fits()))()),
    download() {
      if (use.getState().state !== 'off') return
      stop()
      set({ state: 'loading', part: 0, error: false })
      void navigator.storage?.persist?.()
      send({ download: true })
    },
    remove,
    /** Gone to make room, not because it is not wanted: it is offered again. */
    async forget() {
      await remove()
      localStorage.removeItem(key)
      set({ refused: false })
    },
    refuse() {
      if (!localStorage.getItem(key)) localStorage.setItem(key, 'no')
      set({ offer: false, refused: true })
    },
    /** It is there and did not fail again and again. */
    usable: () => isReady() && (!!worker || Number(localStorage.getItem(STARTS) ?? 0) < 2),
    /** null: there is no model here, or it does not work. */
    async ask(texts: string[], signal?: AbortSignal): Promise<T[] | null> {
      if (!this.usable()) return null
      signal?.throwIfAborted()
      try {
        return await this.run(texts)
      } catch (err) {
        console.error('ai local', err)
        return null
      }
    },
    /** Stops what it is doing now; that is no failed start. */
    cancel() {
      stop()
      localStorage.removeItem(STARTS)
    },
    /** The same as `ask`, but it says what went wrong. */
    async run(texts: string[]): Promise<T[]> {
      if (!worker) localStorage.setItem(STARTS, String(Number(localStorage.getItem(STARTS) ?? 0) + 1))
      clearTimeout(idle)
      try {
        const id = nextId++
        const answers = await new Promise<T[]>((resolve, reject) => {
          waiting.set(id, { resolve, reject })
          send({ id, texts })
        })
        localStorage.removeItem(STARTS)
        return answers
      } finally {
        // gives the memory back when nothing is asked for a while
        clearTimeout(idle)
        idle = setTimeout(() => !waiting.size && stop(), 60_000)
      }
    },
  }
}

export const similarModel = localModel<Float32Array>('aiLocal', FILES, () => new Worker(new URL('./aiLocal.worker.ts', import.meta.url), { type: 'module' }), hasGpu)

/** A place in the sentence that is somebody or something, and how sure that is (0 to 1). */
export type FoundSpan = { kind: 'person' | 'org' | 'place' | 'thing'; from: number; to: number; sure: number }
export type LocalReading = { spans: FoundSpan[]; /** what somebody thinks, as in factRead.ts */ stance: string; sure: number }
export const factModel = localModel<LocalReading>('aiFacts', FACT_FILES, () => new Worker(new URL('./factLocal.worker.ts', import.meta.url), { type: 'module' }))

/** Asks once, when something would use the one for similar texts for the first time. */
export function offerLocal() {
  if (localStorage.getItem('aiLocal') || similarModel.use.getState().state !== 'off' || !navigator.onLine) return
  void similarModel.possible().then((yes) => yes && !localStorage.getItem('aiLocal') && similarModel.use.setState({ offer: true }))
}

/** null: there is no model here, or it does not work. */
export const localEmbed = (items: ({ query: string } | { text: string; title?: string })[], signal?: AbortSignal) => similarModel.ask(items.map(embedText), signal)
