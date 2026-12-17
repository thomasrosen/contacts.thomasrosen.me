import { ChevronLeft, CloudOff, Loader2, X } from 'lucide-react'
import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { CategoriesDialog } from '@/components/Categories'
import { SocialServicesDialog } from '@/components/SocialServices'
import { AddressPeople } from '@/components/AddressPeople'
import { ConnectionEditor, MultiPanel } from '@/components/ConnectionEditor'
import { Dashboard } from '@/components/Dashboard'
import { Graph } from '@/components/Graph'
import { ListPanel } from '@/components/ListPanel'
import { AppHeader } from '@/components/MainViewSwitch'
import { ErrorBoundary, RecoveryActions } from '@/components/Recovery'
import { useSyncStatus } from '@/components/Settings'
import { signOutAndWipe } from '@/model/sync'
import { ThingEditor } from '@/components/ThingEditor'
import { WhoAmI } from '@/components/WhoAmI'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { Ctx, useApp, type MainView, type Selection, type View } from '@/context'
import { BottomBar } from '@/components/PersonActions'
import { useCompact } from '@/hooks/useCompact'
import { useDocVersion, usePresence, type PresenceState } from '@/hooks/useY'
import { personColor, personColorLight } from '@/model/colors'
import { EMPTY_FILTER, type Filter } from '@/model/filter'
import { currentPhoto, isDeleted, liveThings, resolveWho, whoName } from '@/model/ops'
import { flushPendingPhotos, prefetchPhotos, setPhotoKey } from '@/model/photos'
import { getRoots } from '@/model/schema'
import { getSync } from '@/model/sync'
import { cn } from '@/lib/utils'
import { GeoSync } from '@/components/GeoSync'
import { requestMapCamera, whenMapShown, type MapCamera } from '@/components/mapCamera'
import { useDark } from '@/hooks/useDark'

/** The map (MapLibre, ~1 MB) is only loaded when it is shown; the service worker keeps it for offline use. */
const WorldMap = lazy(() => import('@/components/WorldMap'))
const MapLoading = () => (
  <div className="flex h-full items-center justify-center gap-2 bg-[#03050c] text-sm text-white/70">
    <Loader2 className="size-4 animate-spin" /> Karte wird geladen…
  </div>
)


export default function App() {
  // the shared password; who you are is chosen in the next step (WhoAmI)
  const [session, setSession] = useState(() => {
    const key = localStorage.getItem('key')
    return key !== null ? { key } : null
  })
  const [keyRejected, setKeyRejected] = useState(false)
  return (
    <>
      <ErrorBoundary>
        {session ? (
          <Main
            accessKey={session.key}
            onKeyRejected={() => {
              // the shared password was changed: ask for the new one, keep name and local data
              localStorage.removeItem('key')
              setKeyRejected(true)
              setSession(null)
            }}
          />
        ) : (
          <Login
            rejected={keyRejected}
            onDone={(s) => {
              setKeyRejected(false)
              setSession(s)
            }}
          />
        )}
      </ErrorBoundary>
      <UpdatePrompt />
    </>
  )
}

function Login({ onDone, rejected }: { onDone: (s: { key: string }) => void; rejected?: boolean }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await fetch(`/api/check?key=${encodeURIComponent(key)}`)
      if (res.status === 401) return setError('Passwort falsch.')
    } catch {
      // offline: accept, sync starts once online
    }
    localStorage.setItem('key', key)
    onDone({ key })
  }
  return (
    <div className="flex h-full items-center justify-center bg-muted/30 p-4">
      <form onSubmit={submit} className="grid w-full max-w-80 gap-3 rounded-2xl border bg-background p-6 shadow-sm">
        <img src="/icon.svg" alt="" className="size-12 rounded-xl" />
        <h1 className="text-lg font-semibold">Kontakte</h1>
        <div className="grid gap-1">
          <Label>Passwort</Label>
          <Input autoFocus type="password" className="h-10 text-base" value={key} onChange={(e) => setKey(e.target.value)} />
        </div>
        {rejected && !error && <p className="text-sm text-amber-700 dark:text-amber-400">Das gemeinsame Passwort wurde geändert. Bitte das neue eingeben.</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit">Los</Button>
        <button
          type="button"
          className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          onClick={async () => {
            if (!confirm('App auf diesem Gerät komplett zurücksetzen (Cache, gespeicherte Daten)?')) return
            await signOutAndWipe()
            location.reload()
          }}
        >
          Probleme? App zurücksetzen
        </button>
      </form>
    </div>
  )
}

/** Details of the selection. Only shown while something is selected; closing clears the selection. */
const EditorPanel = memo(function EditorPanel() {
  const { doc, selection, select, compact } = useApp()
  // editors show every change at once (typed letters, remote edits)
  useDocVersion(doc)
  if (selection.kind === 'none') return null
  return (
    <div className={cn('flex h-full flex-col bg-muted', compact && 'pr-(--safe-r) pl-(--safe-l)')}>
      <div className="flex shrink-0 items-center px-2 pt-[max(0.5rem,var(--safe-t))] pb-1">
        {compact ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-primary"
            onClick={() =>
              select(
                selection.kind === 'things' && selection.origin
                  ? { kind: 'things', ids: [selection.origin.id] }
                  : selection.kind === 'adr' && selection.from
                    ? { kind: 'things', ids: [selection.from] }
                    : { kind: 'none' },
              )
            }
          >
            <ChevronLeft /> Zurück
          </Button>
        ) : (
          <Button variant="ghost" size="icon-sm" className="ml-auto" title="Schließen (Esc)" onClick={() => select({ kind: 'none' })}>
            <X />
          </Button>
        )}
      </div>
      {/* keyed: another entry starts at the top */}
      <div
        key={selection.kind === 'pair' ? `${selection.a}|${selection.b}` : selection.kind === 'adr' ? `adr|${selection.facet}|${JSON.stringify(selection.parts)}` : selection.ids.join('|')}
        className={cn('min-h-0 flex-1 overflow-y-auto', compact && 'pb-(--safe-b)')}
      >
        {selection.kind === 'things' && selection.ids.length === 1 && <ThingEditor key={selection.ids[0]} id={selection.ids[0]} />}
        {selection.kind === 'things' && selection.ids.length > 1 && <MultiPanel ids={selection.ids} />}
        {selection.kind === 'pair' && <ConnectionEditor key={selection.a + selection.b} a={selection.a} b={selection.b} />}
        {selection.kind === 'adr' && <AddressPeople facet={selection.facet} parts={selection.parts} from={selection.from} />}
      </div>
    </div>
  )
})

/** Keeps photos in sync: upload queued ones when online, prefetch current ones for offline use. */
function PhotoSync() {
  const { doc } = useApp()
  const { online } = useSyncStatus()
  useEffect(() => {
    if (!online) return
    void flushPendingPhotos()
    void prefetchPhotos(liveThings(doc).map(([, t]) => currentPhoto(t)).filter((x): x is string => !!x))
  }, [online, doc])
  useEffect(() => {
    const f = () => void flushPendingPhotos()
    window.addEventListener('online', f)
    return () => window.removeEventListener('online', f)
  }, [])
  return null
}

/**
 * Shown while this device only has data in the old format: the server converts it, so it is
 * waiting for the first sync. Always offers a way out.
 */
function WaitingForServer() {
  const { online } = useSyncStatus()
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-muted/30 p-6 text-center">
      <CloudOff className="size-8 text-muted-foreground" />
      <p className="font-medium">Neues Datenformat</p>
      <p className="max-w-96 text-sm text-muted-foreground">
        {online
          ? 'Verbunden – die Daten werden gerade vom Server geholt. Falls das hängen bleibt: Daten neu vom Server laden.'
          : 'Die Kontakte werden auf dem Server in ein neues Format umgestellt. Bitte mit dem Internet verbinden, dann geht es automatisch weiter.'}
      </p>
      <RecoveryActions />
    </div>
  )
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

/** Bump to reset saved view settings once, when their defaults change. */
const FILTER_VERSION = 2

const loadFilter = (): Filter => {
  try {
    const saved = JSON.parse(localStorage.getItem('filter') ?? '{}')
    // v2: organisations are hidden in the graph by default
    if ((saved.v ?? 1) < FILTER_VERSION) delete saved.showOrgs
    return { ...EMPTY_FILTER, ...saved, query: '' }
  } catch {
    return EMPTY_FILTER
  }
}

function Main({ accessKey, onKeyRejected }: { accessKey: string; onKeyRejected: () => void }) {
  const sync = useMemo(() => getSync(accessKey), [accessKey])
  const { doc, provider, status } = sync
  // who is using the app: a person id from the network (chosen in WhoAmI)
  const [userId, setUserId] = useState<string | null>(() => localStorage.getItem('userId'))
  const pickUser = (id: string | null) => {
    if (id) localStorage.setItem('userId', id)
    else localStorage.removeItem('userId')
    setUserId(id)
  }
  const user = userId ?? ''

  // A rejected password looks like a failing connection; ask the server whether the key is still valid.
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const res = await fetch(`/api/check?key=${encodeURIComponent(accessKey)}`)
        if (alive && res.status === 401) onKeyRejected()
      } catch {
        /* offline */
      }
    }
    void check()
    const onStatus = ({ status }: { status: string }) => status === 'disconnected' && void check()
    provider.on('status', onStatus)
    return () => {
      alive = false
      provider.off('status', onStatus)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, accessKey])
  const compact = useCompact()
  const [selection, setSelection] = useState<Selection>({ kind: 'none' })
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  // the chosen people (Auswahl), kept across views; see AppCtx.picked
  const [pickedState, setPickedState] = useState<string[]>([])
  const pickedRef = useRef(pickedState)
  const setPicked = (next: string[]) => {
    const prev = pickedRef.current
    pickedRef.current = next
    setPickedState(next)
    // while the panel shows exactly the chosen people, it follows the choice
    setSelection((cur) =>
      cur.kind === 'things' && prev.length > 0 && sameIds(cur.ids, prev) ? (next.length ? { kind: 'things', ids: next } : { kind: 'none' }) : cur,
    )
  }
  const togglePick = (ids: string[], on?: boolean) => {
    const cur = pickedRef.current
    const add = on ?? !ids.every((id) => cur.includes(id))
    setPicked(add ? [...cur, ...ids.filter((id) => !cur.includes(id))] : cur.filter((id) => !ids.includes(id)))
  }
  const [view, setView] = useState<View>('all')
  const [filter, setFilter] = useState<Filter>(loadFilter)
  const [listOpen, setListOpen] = useState(true)
  const [mainView, setMainViewState] = useState<MainView>(() => {
    const v = localStorage.getItem('mainView')
    return v === 'map' || v === 'stats' ? v : 'graph'
  })
  const setMainView = (v: MainView) => {
    localStorage.setItem('mainView', v)
    setMainViewState(v)
  }
  const mainRef = useRef<HTMLElement>(null)
  const openMap = (cam: MapCamera, from?: DOMRect) => {
    requestMapCamera(cam)
    setMainView('map')
    if (!compact) return
    setListOpen(false)
    const el = mainRef.current
    if (!el || !from || matchMedia('(prefers-reduced-motion: reduce)').matches) return setSelection({ kind: 'none' })
    // Phone: the map is laid out full size, shifted so its middle sits on the small map, and
    // cut to its size; then it grows to the whole screen above the panel, which closes after.
    const r = el.getBoundingClientRect()
    const dx = from.left + from.width / 2 - (r.left + r.width / 2)
    const dy = from.top + from.height / 2 - (r.top + r.height / 2)
    const ix = Math.max(0, (r.width - from.width) / 2), iy = Math.max(0, (r.height - from.height) / 2)
    const start = { transform: `translate(${dx}px, ${dy}px)`, clipPath: `inset(${iy}px ${ix}px round 12px)` }
    const end = { transform: 'translate(0, 0)', clipPath: 'inset(0px 0px round 0px)' }
    // held on the small map until the big one is drawn (it may still be loading), then grows
    const hold = el.animate([start, start], { duration: 1, fill: 'forwards' })
    el.style.zIndex = '40'
    void whenMapShown(1500)
      .then(() => {
        hold.cancel()
        return el.animate([start, end], { duration: 450, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }).finished
      })
      .finally(() => {
        el.style.zIndex = ''
        setSelection({ kind: 'none' })
      })
  }
  // iOS paints the area under the status bar (and Safari its bars) in the page's colour: dark
  // over the globe, so the map reaches the edge without a light band
  // (dark mode: black under the list, the page colour over the graph)
  const darkTop = mainView === 'map' && !(compact && listOpen)
  const dark = useDark()
  useEffect(() => {
    const color = darkTop ? '#03050c' : !dark ? '#ffffff' : compact && listOpen ? '#000000' : '#0a0a0a'
    document.documentElement.style.backgroundColor = darkTop || dark ? color : ''
    document.body.style.backgroundColor = darkTop || dark ? color : ''
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'theme-color'
      document.head.appendChild(meta)
    }
    meta.content = color
  }, [darkTop, dark, compact, listOpen])
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  // a short message from the settings menu (e.g. after an import) while the list is hidden
  const [note, setNote] = useState('')
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 5000)
    return () => clearTimeout(t)
  }, [note])
  const [socialOpen, setSocialOpen] = useState(false)
  // only the few checks below; list, graph and editors listen to the document themselves
  useDocVersion(doc, { throttleMs: 300 })
  const presenceStates = usePresence(provider)
  const presence: PresenceState[] = useMemo(() => presenceStates.map(([, s]) => s), [presenceStates])
  useMemo(() => setPhotoKey(accessKey), [accessKey])
  const [localReady, setLocalReady] = useState(sync.local.synced)
  useEffect(() => void sync.local.whenSynced.then(() => setLocalReady(true)), [sync])

  useEffect(() => {
    try {
      localStorage.setItem('filter', JSON.stringify({ ...filter, query: '', v: FILTER_VERSION }))
    } catch {
      /* ignore */
    }
  }, [filter])

  // what others see of this session; fields only, so the note editors' cursors stay untouched
  const myName = user ? whoName(doc, user) : ''
  useEffect(() => {
    const aw = provider.awareness
    if (!user) return aw.setLocalState(null)
    if (!aw.getLocalState()) aw.setLocalState({})
    aw.setLocalStateField('user', { id: user, name: myName, color: personColor(user), colorLight: personColorLight(user) })
  }, [provider, user, myName])
  const focusId = selection.kind === 'things' && selection.ids.length === 1 ? selection.ids[0] : null
  useEffect(() => {
    if (user) provider.awareness.setLocalStateField('focus', focusId)
  }, [provider, user, focusId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // not while a menu, dialog or list of suggestions is open (Escape closes that first)
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement)?.closest?.('[role=dialog],[role=menu],[role=combobox][aria-expanded=true]')) return
      // first the open panel, then the chosen people
      if (selectionRef.current.kind !== 'none') setSelection({ kind: 'none' })
      else setPicked([])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Cmd/Ctrl/Shift click adds to the chosen people (starting with the one that is open) and shows them
  const clickThing = (id: string, additive: boolean) => {
    if (!additive) return setSelection({ kind: 'things', ids: [id] })
    const cur = selectionRef.current
    const base = pickedRef.current.length ? pickedRef.current : cur.kind === 'things' ? cur.ids : []
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id]
    pickedRef.current = next
    setPickedState(next)
    setSelection(next.length ? { kind: 'things', ids: next } : { kind: 'none' })
  }

  // merged or deleted meanwhile (here or on another device): no longer chosen
  const pickedKey = pickedState.filter((id) => {
    const t = getRoots(doc).things.get(id)
    return t && !isDeleted(t)
  }).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const picked = useMemo(() => (pickedKey ? pickedKey.split('|') : []), [pickedKey])

  // memoised, so list, graph and editor only re-render when something they use changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ctx = useMemo(() => ({
    doc,
    provider,
    status,
    user,
    accessKey,
    selection,
    select: setSelection,
    clickThing,
    view,
    setView,
    filter,
    setFilter,
    openCategories: () => setCategoriesOpen(true),
    openSocialServices: () => setSocialOpen(true),
    switchUser: () => pickUser(null),
    compact,
    listOpen,
    setListOpen,
    mainView,
    setMainView,
    openMap,
    picked,
    togglePick,
    clearPicked: () => setPicked([]),
  }), [doc, provider, status, user, accessKey, selection, view, filter, compact, listOpen, mainView, picked])

  // the chosen person may have been merged into another one (follow it) or deleted (choose again)
  const synced = provider.synced || status.lastSyncAt > 0
  const me = userId ? resolveWho(doc, userId) : ''
  useEffect(() => {
    if (userId && me && me !== userId && getRoots(doc).things.has(me)) pickUser(me)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, userId])
  const meMissing = !!userId && localReady && synced && (!getRoots(doc).things.has(me) || isDeleted(getRoots(doc).things.get(me)))
  const choosing = !userId || meMissing

  // old-format data only (the server converts it; things appear with the first sync)
  const oldFormat = localReady && getRoots(doc).things.size === 0 && doc.getMap('persons').size > 0
  const editing = selection.kind !== 'none'

  return (
    <Ctx.Provider value={ctx}>
      {oldFormat ? (
        <WaitingForServer />
      ) : choosing ? (
        <WhoAmI doc={doc} loading={!synced && !localReady} onPick={pickUser} />
      ) : (
        <div className="app-frame flex overflow-hidden" /* see index.css: reaches under the status bar and Safari's bars */>
          {listOpen && (
            // desktop: a card like the editor on the right (margin, rounded, shadow), above the map
            <aside className={cn('absolute z-20', compact ? 'inset-0' : 'inset-y-0 left-0 w-(--list-w) py-3 pl-3')}>
              {compact ? (
                <ListPanel presence={presence} />
              ) : (
                <div className="h-full overflow-hidden rounded-2xl shadow-lg">
                  <ListPanel presence={presence} />
                </div>
              )}
            </aside>
          )}
          <main
            ref={mainRef}
            className="relative min-w-0 flex-1"
            style={
              {
                // the toolbars of graph and map: below the floating header on the phone
                '--toolbar-top': compact ? 'calc(var(--safe-t) + 4.25rem)' : 'var(--edge-t)',
                // desktop: the list floats above the left part; graph and map buttons start next to it
                '--pane-l': !compact && listOpen ? 'var(--list-w)' : '0px',
              } as React.CSSProperties
            }
          >
            {compact && !listOpen && (
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 pt-[calc(var(--safe-t)+0.5rem)] pr-(--edge-r) pl-(--edge-l) [&_button]:pointer-events-auto">
                {/* graph and map run up under the status bar, edge to edge, without a band over them */}
                <AppHeader presence={presence} floating onMessage={setNote} />
                {note && <p className="mx-auto mt-2 w-fit rounded-full bg-background/90 px-3 py-1 text-xs shadow-sm backdrop-blur">{note}</p>}
              </div>
            )}
            {mainView === 'map' ? (
              <Suspense fallback={<MapLoading />}>
                <WorldMap />
              </Suspense>
            ) : mainView === 'stats' ? (
              <Dashboard />
            ) : (
              // the graph only uses the space next to the list (the map reaches under it)
              <div className="absolute inset-0 bg-muted/30 pl-(--pane-l)">
                <Graph presence={presence} />
              </div>
            )}
            <BottomBar />
            {/* desktop: a floating card above the graph, so the graph keeps its size and position */}
            {editing && !compact && (
              <aside className="absolute top-3 right-3 bottom-3 z-20 w-[26rem] max-w-[calc(100%-1.5rem)] animate-in overflow-hidden rounded-2xl shadow-lg duration-200 fade-in-0 slide-in-from-right-4">
                <EditorPanel />
              </aside>
            )}
          </main>
          {editing && compact && (
            <aside className="absolute inset-0 z-30 animate-in duration-200 fade-in-0 slide-in-from-right-8">
              <EditorPanel />
            </aside>
          )}
          <div className="app-corners" aria-hidden />
        </div>
      )}
      <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
      <SocialServicesDialog open={socialOpen} onOpenChange={setSocialOpen} />
      <PhotoSync />
      {!oldFormat && !choosing && <GeoSync />}
    </Ctx.Provider>
  )
}
