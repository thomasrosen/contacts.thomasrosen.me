import type { Session } from 'splat.js'
import { Box, Download, ImagePlus, RotateCcw, X } from 'lucide-react'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { Segmented } from '@/components/calendar/segmented'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { readPhotos } from './photos'
import { hasWebGpu, PHOTOS, reconstruct, type Photo, type Progress, type Quality } from './reconstruct'
import { Viewer } from './viewer'

const QUALITIES: { value: Quality; label: string }[] = [
  { value: 'quick', label: 'Schnell' },
  { value: 'normal', label: 'Normal' },
  { value: 'fine', label: 'Fein' },
]

/** What went wrong, in words that say what to do next. */
function reason(e: unknown) {
  const text = e instanceof Error ? e.message : String(e)
  if (/overlap|sparse|enough matches|candidate|initialization/i.test(text)) return 'Die Fotos passen nicht genug zusammen. Nimm mehr Fotos vom selben Ort, die sich deutlich überlappen.'
  if (/memory|exceed|device|lost/i.test(text)) return 'Der Speicher der Grafikkarte reicht nicht. Nimm weniger Fotos oder „Schnell“.'
  return `Das hat nicht geklappt: ${text}`
}

/** Keeps the screen on while something is computed. */
function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined, over = false
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then((l) => (over ? void l.release() : (lock = l)), () => {})
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [on])
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function Page() {
  const [supported, setSupported] = useState(true)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState<string>()
  const [quality, setQuality] = useState<Quality>('quick')
  const [progress, setProgress] = useState<Progress>()
  const [session, setSession] = useState<Session>()
  const [done, setDone] = useState(false)
  const [shown, setShown] = useState<string>()
  const [over, setOver] = useState(false)
  const run = useRef<AbortController>(null)
  const picker = useRef<HTMLInputElement>(null)
  const running = !!progress && !done
  useAwake(running)
  useEffect(() => void hasWebGpu().then(setSupported), [])

  const add = async (files: File[]) => {
    setReading(true)
    setNote(undefined)
    const { photos: found, unreadable } = await readPhotos(files)
    const all = [...photos, ...found]
    for (const p of all.slice(PHOTOS.max)) URL.revokeObjectURL(p.url)
    setPhotos(all.slice(0, PHOTOS.max))
    setReading(false)
    const notes = [unreadable && `${unreadable} Fotos kann dieser Browser nicht lesen. HEIC geht in Safari, sonst als JPG exportieren.`, all.length > PHOTOS.max && `Nur die ersten ${PHOTOS.max} Fotos werden verwendet.`]
    setNote(notes.filter(Boolean).join(' ') || undefined)
  }

  const stop = () => {
    run.current?.abort()
    run.current = null
    setSession(undefined)
    setProgress(undefined)
    setDone(false)
    setShown(undefined)
  }

  const fail = (e: unknown) => {
    console.error('[3d]', e)
    stop()
    setNote(reason(e))
  }

  const start = async () => {
    const ac = new AbortController()
    run.current = ac
    setNote(undefined)
    setProgress({ label: 'Fotos lesen', part: 0 })
    const failed = (e: unknown) => run.current === ac && fail(e)
    try {
      await reconstruct(photos, quality, { signal: ac.signal, onProgress: setProgress, onReady: setSession, onDone: () => setDone(true), onLost: () => failed(new Error('device lost')) })
    } catch (e) {
      failed(e)
    }
  }

  if (progress) {
    const placed = new Set(session?.recon?.cams.map((c) => session.frames[c.imgIdx].name))
    return (
      <main className="fixed inset-0 overflow-hidden bg-black text-white select-none">
        {session ? (
          <Viewer session={session} photo={shown} />
        ) : (
          <div className="grid h-full grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] content-start gap-1 overflow-hidden p-1 opacity-40">
            {photos.map((p) => (
              <img key={p.id} src={p.url} alt="" className="aspect-square size-full rounded-md object-cover" />
            ))}
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-3 bg-linear-to-t from-black/70 to-transparent px-4 pt-16 pb-[max(1rem,env(safe-area-inset-bottom))] *:pointer-events-auto">
          {session && (
            <div className="flex gap-1.5 overflow-x-auto py-1">
              {photos.map((p, i) => (
                <button key={p.id} type="button" disabled={!placed.has(p.id)} aria-label={`Foto ${i + 1}`} aria-pressed={shown === p.id} title={placed.has(p.id) ? undefined : 'Passt nicht zu den anderen'} onClick={() => setShown(p.id)} className="shrink-0 rounded-md ring-white transition disabled:opacity-25 disabled:grayscale aria-pressed:ring-2">
                  <img src={p.url} alt="" className="size-12 rounded-md object-cover" />
                </button>
              ))}
            </div>
          )}
          <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center gap-3">
            {running ? (
              <>
                <div className="min-w-0 flex-1" aria-live="polite">
                  <p className="truncate text-sm font-medium">{progress.label}</p>
                  <p className="h-5 truncate text-sm text-white/70 tabular-nums">{progress.detail}</p>
                </div>
                {session && (
                  <Button size="lg" variant="secondary" className="rounded-full px-4" onClick={() => void session.finish().catch(fail)}>
                    Reicht so
                  </Button>
                )}
                <Button size="lg" variant="ghost" className="rounded-full px-4" onClick={stop}>
                  Abbrechen
                </Button>
                <div role="progressbar" aria-label={progress.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.part * 100)} className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                  <div className="h-full rounded-full bg-white transition-[width] duration-500" style={{ width: `${progress.part * 100}%` }} />
                </div>
              </>
            ) : (
              <>
                <p className="flex-1 text-sm text-white/70 tabular-nums">
                  {placed.size} von {photos.length} Fotos verwendet
                </p>
                <Button size="lg" variant="secondary" className="rounded-full px-4" onClick={() => void session?.exportPlyBlob().then((b) => save(b, 'szene.ply'), (e: unknown) => console.error('[3d]', e))}>
                  <Download /> Sichern
                </Button>
                <Button size="lg" variant="ghost" className="rounded-full px-4" onClick={stop}>
                  <RotateCcw /> Neu
                </Button>
              </>
            )}
          </div>
        </div>
      </main>
    )
  }

  const enough = photos.length >= PHOTOS.min
  return (
    <main
      className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-28"
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void add([...e.dataTransfer.files])
      }}
    >
      <h1 className="text-3xl font-semibold tracking-tight">3D aus Fotos</h1>
      {!supported && <p role="alert" className="rounded-2xl bg-destructive/10 p-4 text-destructive">Dieser Browser hat kein WebGPU. Chrome, Edge oder Safari ab Version 26 können es.</p>}
      <button type="button" onClick={() => picker.current?.click()} className={cn('flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed px-6 py-10 text-center transition-colors hover:bg-muted/60', over && 'border-primary bg-muted')}>
        <ImagePlus className="size-8 text-muted-foreground" />
        <span className="font-medium">{reading ? 'Fotos lesen …' : 'Fotos hinzufügen'}</span>
        <span className="text-sm text-muted-foreground">Bleiben auf diesem Gerät</span>
      </button>
      <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => {
        void add([...(e.target.files ?? [])])
        e.target.value = ''
      }} />
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[['Mindestens', PHOTOS.min], ['Empfohlen', PHOTOS.good.join('–')], ['Höchstens', PHOTOS.max]].map(([name, value]) => (
          <div key={name} className="flex flex-col-reverse rounded-2xl bg-muted/60 py-3">
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {note && <p role="alert" className="rounded-2xl bg-muted p-4 text-sm">{note}</p>}
      {photos.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-1.5">
          {photos.map((p, i) => (
            <li key={p.id} className="group relative">
              <img src={p.url} alt="" loading="lazy" className="aspect-square size-full rounded-lg object-cover" />
              <button type="button" aria-label={`Foto ${i + 1} entfernen`} className="absolute top-1 right-1 rounded-full bg-black/60 p-1 text-white opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" onClick={() => {
                URL.revokeObjectURL(p.url)
                setPhotos(photos.filter((x) => x !== p))
              }}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="fixed inset-x-0 bottom-0 border-t bg-background/85 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <Segmented label="Qualität" value={quality} options={QUALITIES} onChange={setQuality} className="max-w-72" />
          <Button size="lg" className="ml-auto h-10 rounded-full px-5 tabular-nums" disabled={!enough || !supported || reading} onClick={() => void start()}>
            <Box /> {photos.length && !enough ? `Noch ${PHOTOS.min - photos.length} Fotos` : 'Starten'}
          </Button>
        </div>
      </div>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
