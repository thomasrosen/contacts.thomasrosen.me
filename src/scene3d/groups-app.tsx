import { tr } from '@/i18n'
import type { Session } from 'splat.js'
import { ArrowLeft, Box, Download, RotateCcw, Search } from '@/components/icons'
import { useEffect, useRef, useState } from 'react'
import { Segmented } from '@/components/calendar/segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { computeGroup, ENOUGH, findGroups, type Group } from './groups'
import { Bar, LensPicker, PhotoGrid, PhotoStrip, PickPage } from './parts'
import { PHOTOS, type Progress, type Quality } from './reconstruct'
import { QUALITIES, reason, save, TRACK, useAwake, usePhotos, useSupported } from './shared'
import { Tidy, TIDY, type Tidying } from './tidy'
import { Viewer } from './viewer'

type Found = Awaited<ReturnType<typeof findGroups>>
type Scene = { session: Session; tidy: Tidy; took: number }
type State = { waiting?: boolean; progress?: Progress; scene?: Scene; error?: string }

/** From fine to coarse, and from close to far: each step of the slider is as much larger as the one before. */
const SIZES = [0.003, 0.2], REACHES = [0.3, 5]
const toSlider = ([low, high]: number[], value: number) => Math.log(value / low) / Math.log(high / low)
const fromSlider = ([low, high]: number[], part: number) => low * (high / low) ** part

const count = (photos: unknown[]) => tr('scene.n-photos', { n: photos.length })
const minutes = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`)

/** Which photos belong together comes first; then the chosen groups are computed one after the other, unseen. */
export function Groups3d({ ai = false }: { ai?: boolean }) {
  const supported = useSupported(), { photos, lens, setLens, reading, note, setNote, add, remove } = usePhotos()
  const [quality, setQuality] = useState<Quality>('normal')
  const [searching, setSearching] = useState<Progress>()
  const [found, setFound] = useState<Found>()
  const [chosen, setChosen] = useState(new Set<string>())
  const [states, setStates] = useState<Record<string, State>>({})
  const [open, setOpen] = useState<string>()
  const run = useRef<AbortController>(null)
  /** what is computed keeps its place on the graphics card until everything starts anew */
  const sessions = useRef(new Map<string, Session>())
  const computing = Object.values(states).some((s) => s.waiting || s.progress)
  useAwake(!!searching || computing)

  /** A scene computed before stays until the new one is there. */
  const set = (id: string, state: (scene?: Scene) => State) => setStates((all) => ({ ...all, [id]: state(all[id]?.scene) }))

  const again = () => {
    run.current?.abort()
    for (const s of sessions.current.values()) s.dispose()
    sessions.current.clear()
    setSearching(undefined)
    setFound(undefined)
    setStates({})
    setOpen(undefined)
  }

  const search = async () => {
    const ac = new AbortController()
    run.current = ac
    setNote(undefined)
    setSearching({ label: tr('scene.read-photos'), part: 0 })
    try {
      const result = await findGroups(photos, lens, ai, ac.signal, setSearching)
      if (ac.signal.aborted) return
      setSearching(undefined)
      if (!result.groups.length) return setNote(reason(new Error('overlap')))
      setFound(result)
      setChosen(new Set(result.groups.filter((g, i) => !i || g.photos.length >= ENOUGH).map((g) => g.id)))
    } catch (e) {
      if (ac.signal.aborted) return
      console.error('[3d]', e)
      setSearching(undefined)
      setNote(reason(e))
    }
  }

  const compute = async (groups: Group[], { framed }: Found) => {
    const ac = new AbortController()
    run.current = ac
    setStates((all) => ({ ...all, ...Object.fromEntries(groups.map((g) => [g.id, { waiting: true, scene: all[g.id]?.scene }])) }))
    for (const g of groups) {
      // of its own: stopping later ones leaves the finished ones alone
      const own = new AbortController(), stop = () => own.abort(ac.signal.reason), started = performance.now()
      ac.signal.addEventListener('abort', stop, { once: true })
      try {
        set(g.id, (scene) => ({ scene, progress: { label: tr('scene.read-photos'), part: 0 } }))
        const session = await computeGroup(g, framed, quality, own.signal, (progress) => own.signal.aborted || set(g.id, (scene) => ({ scene, progress })))
        const tidy = await Tidy.of(session)
        ac.signal.throwIfAborted()
        tidy.apply(TIDY)
        const took = performance.now() - started, before = sessions.current.get(g.id)
        sessions.current.set(g.id, session)
        set(g.id, () => ({ scene: { session, tidy, took } }))
        setChosen((all) => new Set([...all].filter((id) => id !== g.id)))
        before?.dispose()
      } catch (e) {
        if (ac.signal.aborted) return
        console.error('[3d]', e)
        set(g.id, (scene) => ({ scene, error: reason(e) }))
      } finally {
        ac.signal.removeEventListener('abort', stop)
      }
    }
  }

  const cancel = () => {
    run.current?.abort()
    setStates((all) => Object.fromEntries(Object.entries(all).map(([id, { scene }]) => [id, { scene }])))
  }

  const group = found?.groups.find((g) => g.id === open), scene = group && states[group.id]?.scene
  if (group && scene) return <SceneView key={group.id} group={group} scene={scene} onClose={() => setOpen(undefined)} />

  const enough = photos.length >= 3
  if (!found)
    return (
      <PickPage href={ai ? '/3d/ki/' : '/3d/gruppen/'} supported={supported} reading={reading} onAdd={(files) => !searching && void add(files)}>
        {note && <p role="alert" className="rounded-2xl bg-muted p-4 text-sm">{note}</p>}
        {!searching && <LensPicker photos={photos} value={lens} onChange={setLens} />}
        {photos.length > 0 && <PhotoGrid photos={photos} onRemove={searching ? undefined : remove} />}
        <Bottom>
          {searching ? (
            <>
              <Doing progress={searching} />
              <Button size="lg" variant="ghost" className="h-10 rounded-full px-4" onClick={again}>
                {tr('scene.cancel')}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground tabular-nums">{photos.length ? count(photos) : tr('scene.at-most-photos', { max: PHOTOS.max })}</p>
              <Button size="lg" className="ml-auto h-10 rounded-full px-5" disabled={!enough || !supported || !!reading} onClick={() => void search()}>
                <Search /> {tr('scene.find-groups')}
              </Button>
            </>
          )}
        </Bottom>
      </PickPage>
    )

  const toDo = found.groups.filter((g) => chosen.has(g.id))
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-8 px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-40">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">{found.groups.length === 1 ? tr('scene.one-group') : tr('scene.n-groups', { n: found.groups.length })}</h1>
        <Button variant="ghost" className="rounded-full px-3" onClick={again}>
          <RotateCcw /> {tr('scene.new')}
        </Button>
      </header>
      {found.groups.map((g, i) => {
        const state = states[g.id] ?? {}, name = tr('scene.group-n', { x: i + 1 })
        return (
          <section key={g.id} className="flex flex-col gap-3">
            <div className="flex min-h-10 items-center gap-3">
              <label className="flex min-w-0 flex-1 items-center gap-3 text-lg font-semibold tabular-nums">
                <Checkbox checked={chosen.has(g.id)} disabled={computing} onCheckedChange={(on) => setChosen(new Set(on ? [...chosen, g.id] : [...chosen].filter((id) => id !== g.id)))} />
                <span>
                  {name} <span className="font-normal text-muted-foreground">{count(g.photos)}</span>
                </span>
              </label>
              {!state.scene && !state.waiting && !state.progress && g.photos.length < ENOUGH && <span className="text-sm text-muted-foreground">{tr('scene.few-photos')}</span>}
              {state.waiting && <span className="text-sm text-muted-foreground">{tr('scene.waiting')}</span>}
              {state.scene && (
                <>
                  <span className="text-sm text-muted-foreground tabular-nums">{minutes(state.scene.took)}</span>
                  <Button className="h-9 rounded-full px-4" onClick={() => setOpen(g.id)}>
                    <Box /> {tr('scene.view')}
                  </Button>
                </>
              )}
            </div>
            {state.progress && <Doing progress={state.progress} />}
            {state.error && <p role="alert" className="rounded-2xl bg-destructive/10 p-4 text-sm text-destructive">{state.error}</p>}
            <PhotoGrid photos={g.photos} />
          </section>
        )
      })}
      {found.left.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold tabular-nums">
            {tr('scene.too-little-overlap')} <span className="font-normal text-muted-foreground">{count(found.left)}</span>
          </h2>
          <PhotoGrid photos={found.left} />
        </section>
      )}
      <Bottom>
        <Segmented label={tr('scene.quality')} value={quality} options={QUALITIES} onChange={setQuality} className={cn('max-w-72', computing && 'pointer-events-none opacity-50')} />
        {computing ? (
          <Button size="lg" variant="secondary" className="ml-auto h-10 rounded-full px-5" onClick={cancel}>
            {tr('scene.cancel')}
          </Button>
        ) : (
          <Button size="lg" className="ml-auto h-10 rounded-full px-5 tabular-nums" disabled={!toDo.length} onClick={() => void compute(toDo, found)}>
            <Box /> {toDo.length > 1 ? tr('scene.compute-groups', { n: toDo.length }) : tr('scene.compute')}
          </Button>
        )}
      </Bottom>
    </main>
  )
}

const Bottom = ({ children }: { children: React.ReactNode }) => (
  <div className="fixed inset-x-0 bottom-0 z-10 border-t bg-background/85 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
    <div className="mx-auto flex max-w-3xl items-center gap-3">{children}</div>
  </div>
)

const Doing = ({ progress: { label, detail, part } }: { progress: Progress }) => (
  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
    <p className="flex justify-between gap-3 text-sm" aria-live="polite">
      <span className="truncate font-medium">{label}</span>
      <span className="shrink-0 text-muted-foreground tabular-nums">{detail}</span>
    </p>
    <Bar label={label} part={part} />
  </div>
)

function SceneView({ group, scene: { session, tidy }, onClose }: { group: Group; scene: Scene; onClose: () => void }) {
  const [shown, setShown] = useState<string>()
  const [tidying, setTidying] = useState<Tidying>(TIDY)

  useEffect(() => {
    const frame = requestAnimationFrame(() => tidy.apply(tidying))
    return () => cancelAnimationFrame(frame)
  }, [tidy, tidying])

  return (
    <main className="fixed inset-0 overflow-hidden bg-black text-white select-none">
      <Viewer session={session} photo={shown} />
      <Button size="lg" variant="secondary" className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 rounded-full px-4" onClick={onClose}>
        <ArrowLeft /> {tr('scene.groups')}
      </Button>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-3 bg-linear-to-t from-black/70 to-transparent px-4 pt-16 pb-[max(1rem,env(safe-area-inset-bottom))] *:pointer-events-auto">
        <PhotoStrip photos={group.photos} placed={new Set(group.photos.map((p) => p.id))} shown={shown} onShow={(p) => setShown(p.id)} />
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <Switch checked={tidying.on} onCheckedChange={(on) => setTidying({ ...tidying, on })} className="data-checked:bg-green-500 data-unchecked:bg-white/30 dark:data-unchecked:bg-white/30" /> {tr('scene.tidied')}
          </label>
          <label className={cn('flex min-w-40 flex-1 items-center gap-2 transition-opacity', !tidying.on && 'opacity-40')}>
            {tr('scene.crop')}
            <input type="range" min={0} max={1} step="any" disabled={!tidying.on} value={toSlider(REACHES, tidying.reach)} onChange={(e) => setTidying({ ...tidying, reach: fromSlider(REACHES, e.target.valueAsNumber) })} className={TRACK} />
          </label>
          <label className={cn('flex min-w-40 flex-1 items-center gap-2 transition-opacity', !tidying.on && 'opacity-40')}>
            {tr('scene.splat-size')}
            <input type="range" min={0} max={1} step="any" disabled={!tidying.on} value={toSlider(SIZES, tidying.size)} onChange={(e) => setTidying({ ...tidying, size: fromSlider(SIZES, e.target.valueAsNumber) })} className={TRACK} />
          </label>
          <Button size="lg" variant="secondary" className="rounded-full px-4" onClick={() => void session.exportPlyBlob().then((b) => save(b, 'szene.ply'), (e: unknown) => console.error('[3d]', e))}>
            <Download /> {tr('scene.save')}
          </Button>
        </div>
      </div>
    </main>
  )
}
