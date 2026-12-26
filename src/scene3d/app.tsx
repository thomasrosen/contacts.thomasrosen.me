import { tr } from '@/i18n'
import type { Session } from 'splat.js'
import { Box, Download, RotateCcw } from '@/components/icons'
import { useMemo, useRef, useState } from 'react'
import { Segmented } from '@/components/calendar/segmented'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Bar, LensPicker, PhotoGrid, PhotoStrip, PickPage } from './parts'
import { inOrder, type Photo } from './photos'
import { PHOTOS, reconstruct, type Progress, type Quality } from './reconstruct'
import { QUALITIES, reason, save, useAwake, usePhotos, useSupported } from './shared'
import { readTime, stopsOf, type Stop } from './time'
import type { Timeline } from './timeline'
import { TimeSlider } from './time-slider'
import { Viewer } from './viewer'

/** Photos in, scene out. With `timed`, the scene can be seen as it was at any of the times the photos are from. */
export function Scene3d({ timed, video }: { timed?: boolean; video?: boolean }) {
  const supported = useSupported(), { photos, setPhotos, lens, setLens, reading, note, setNote, add, remove } = usePhotos()
  const [quality, setQuality] = useState<Quality>('quick')
  const [progress, setProgress] = useState<Progress>()
  const [session, setSession] = useState<Session>()
  const [done, setDone] = useState(false)
  const [shown, setShown] = useState<string>()
  const [chosen, setChosen] = useState(new Set<string>())
  const [date, setDate] = useState('')
  const [times, setTimes] = useState<{ timeline: Timeline; stops: Stop[] }>()
  const [at, setAt] = useState<number | null>(null)
  const stops = useMemo(() => stopsOf(photos), [photos])
  const run = useRef<AbortController>(null)
  const running = !!progress && !done
  useAwake(running)

  const stop = () => {
    run.current?.abort()
    run.current = null
    setSession(undefined)
    setProgress(undefined)
    setDone(false)
    setShown(undefined)
    setTimes(undefined)
    setAt(null)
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
    setProgress({ label: tr('scene.read-photos'), part: 0 })
    const failed = (e: unknown) => run.current === ac && fail(e)
    try {
      await reconstruct(photos, lens, quality, timed ? stops : undefined, {
        signal: ac.signal,
        onProgress: setProgress,
        onReady: setSession,
        onDone: (found) => {
          setTimes(found)
          setDone(true)
        },
        onLost: () => failed(new Error('device lost')),
      })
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
            <PhotoStrip photos={photos} placed={placed} shown={shown} onShow={(p) => {
              setShown(p.id)
              if (times) setAt(times.stops.find((s) => s.ids.includes(p.id))?.at ?? null)
            }} />
          )}
          {times && <TimeSlider {...times} at={at} onChange={setAt} />}
          <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center gap-3">
            {running ? (
              <>
                <div className="min-w-0 flex-1" aria-live="polite">
                  <p className="truncate text-sm font-medium">{progress.label}</p>
                  <p className="h-5 truncate text-sm text-white/70 tabular-nums">{progress.detail}</p>
                </div>
                {session && !progress.stop && (
                  <Button size="lg" variant="secondary" className="rounded-full px-4" onClick={() => void session.finish().catch(fail)}>
                    {tr('scene.good-enough')}
                  </Button>
                )}
                <Button size="lg" variant="ghost" className="rounded-full px-4" onClick={stop}>
                  {tr('scene.cancel')}
                </Button>
                <Bar label={progress.label} part={progress.part} className="bg-white/20" />
              </>
            ) : (
              <>
                <p className="flex-1 text-sm text-white/70 tabular-nums">
                  {tr('scene.photos-used', { n: placed.size, n2: photos.length })}
                </p>
                <Button size="lg" variant="secondary" className="rounded-full px-4" onClick={() => void session?.exportPlyBlob().then((b) => save(b, 'szene.ply'), (e: unknown) => console.error('[3d]', e))}>
                  <Download /> {tr('scene.save')}
                </Button>
                <Button size="lg" variant="ghost" className="rounded-full px-4" onClick={stop}>
                  <RotateCcw /> {tr('scene.new')}
                </Button>
              </>
            )}
          </div>
        </div>
      </main>
    )
  }

  const enough = photos.length >= PHOTOS.min, undated = photos.filter((p) => p.at === undefined), missing = !!timed && (undated.length > 0 || stops.length < 2)
  const byId = new Map(photos.map((p) => [p.id, p]))
  const groups: { label?: string; photos: Photo[] }[] = timed ? [...(undated.length ? [{ label: tr('scene.no-date'), photos: undated }] : []), ...stops.map((s) => ({ label: s.label, photos: s.ids.map((id) => byId.get(id)!) }))] : photos.length ? [{ photos }] : []
  /** without a choice, the photos without a date get one */
  const dating = photos.some((p) => chosen.has(p.id)) ? photos.filter((p) => chosen.has(p.id)) : undated
  return (
    <PickPage href={timed ? '/3d/zeit/' : video ? '/3d/video/' : '/3d/'} supported={supported} reading={reading} onAdd={(files) => void add(files)}>
      {!video && <dl className="grid grid-cols-3 gap-2 text-center">
        {[[tr('scene.at-least'), PHOTOS.min], timed ? [tr('scene.each-time'), tr('scene.from-n', { n: PHOTOS.each })] : [tr('scene.recommended'), PHOTOS.good.join('–')], [tr('scene.at-most'), PHOTOS.max]].map(([name, value]) => (
          <div key={name} className="flex flex-col-reverse rounded-2xl bg-muted/60 py-3">
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>}
      <LensPicker photos={photos} value={lens} onChange={setLens} />
      {note && <p role="alert" className="rounded-2xl bg-muted p-4 text-sm">{note}</p>}
      {groups.map(({ label, photos: some }) => (
        <section key={label ?? ''} className="flex flex-col gap-2">
          {label && (
            <h2>
              <button type="button" className="text-lg font-semibold tabular-nums" onClick={() => setChosen(some.every((p) => chosen.has(p.id)) ? new Set() : new Set(some.map((p) => p.id)))}>
                {label} <span className="font-normal text-muted-foreground">{some.length}</span>
              </button>
            </h2>
          )}
          <PhotoGrid photos={some} onRemove={remove} wrap={timed ? (p, i, thumb) => (
            <button type="button" aria-label={tr('scene.photo-of', { label, n: i + 1 })} aria-pressed={chosen.has(p.id)} className="block w-full rounded-lg ring-primary ring-offset-2 ring-offset-background aria-pressed:ring-2" onClick={() => setChosen(new Set(chosen.has(p.id) ? [...chosen].filter((id) => id !== p.id) : [...chosen, p.id]))}>
              {thumb}
            </button>
          ) : undefined} />
        </section>
      ))}
      <div className="fixed inset-x-0 bottom-0 border-t bg-background/85 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        {timed && dating.length > 0 && (
          <form className="mx-auto mb-3 flex max-w-3xl items-center gap-2" onSubmit={(e) => {
            e.preventDefault()
            const time = readTime(date)
            if (time === undefined) return
            const ids = new Set(dating.map((p) => p.id))
            setPhotos(inOrder(photos.map((p) => (ids.has(p.id) ? { ...p, at: time } : p))))
            setChosen(new Set())
            setDate('')
          }}>
            <label htmlFor="date" className="shrink-0 text-sm tabular-nums">{tr('scene.n-photos-from', { n: dating.length })}</label>
            <Input id="date" value={date} onChange={(e) => setDate(e.target.value)} placeholder={tr('scene.date-example')} autoComplete="off" className="max-w-56" />
            <Button type="submit" variant="secondary" className="rounded-full px-4" disabled={readTime(date) === undefined}>
              {tr('scene.set')}
            </Button>
          </form>
        )}
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <Segmented label={tr('scene.quality')} value={quality} options={QUALITIES} onChange={setQuality} className="max-w-72" />
          <Button size="lg" className="ml-auto h-10 rounded-full px-5 tabular-nums" disabled={!enough || missing || !supported || !!reading} onClick={() => void start()}>
            <Box /> {photos.length && !enough ? tr('scene.more-photos', { x: PHOTOS.min - photos.length }) : photos.length && missing ? (undated.length ? tr('scene.date-missing') : tr('scene.second-date-missing')) : tr('scene.start')}
          </Button>
        </div>
      </div>
    </PickPage>
  )
}
