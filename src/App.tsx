import { CloudOff, Loader2 } from 'lucide-react'
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CategoriesDialog } from '@/components/Categories'
import { GenerationsDialog } from '@/components/Generations'
import { PlaceCategoriesDialog } from '@/components/PlaceCategories'
import { OrgCategoryPage } from '@/components/OrgCategoryPage'
import { PlacePage } from '@/components/PlacePage'
import { RolesDialog } from '@/components/Roles'
import { SocialServicesDialog } from '@/components/SocialServices'
import { LanguagePeople } from '@/components/LanguagePeople'
import { AddressPeople } from '@/components/AddressPeople'
import { ConnectionEditor, MultiPanel } from '@/components/ConnectionEditor'
import { Dashboard } from '@/components/Dashboard'
import { EventEditor } from '@/components/EventEditor'
import { Events } from '@/components/Events'
import { Graph } from '@/components/Graph'
import { OrgChart } from '@/components/OrgChart'
import { FamilyTree } from '@/components/FamilyTree'
import { orgFocus, treeFocus } from '@/components/treeFocus'
import { ListPanel } from '@/components/ListPanel'
import { AppHeader, TopBar } from '@/components/MainViewSwitch'
import { SearchScreen } from '@/components/Search'
import { Documents } from '@/components/doc/Documents'
import { Photos } from '@/components/photo/Photos'
import { PhotoPanel } from '@/components/photo/PhotoPanel'
import { PhotoViewer } from '@/components/photo/PhotoViewer'
import { ErrorBoundary, RecoveryActions } from '@/components/Recovery'
import { useSyncStatus } from '@/components/Settings'
import { signOutAndWipe } from '@/model/sync'
import { PhotoDropArea } from '@/components/PhotoUpload'
import { ScreenDrop } from '@/components/ScreenDrop'
import { ThingEditor } from '@/components/ThingEditor'
import { CountViews } from '@/components/Usage'
import { WhoAmI } from '@/components/WhoAmI'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { Ctx, useApp, type AppCtx, type MainView, type Selection, type View } from '@/context'
import { BottomBar, PersonMenus } from '@/components/PersonActions'
import { MarkPicked } from '@/components/ThingAvatar'
import { useCompact } from '@/hooks/useCompact'
import { useDocVersion, usePresence, type PresenceState } from '@/hooks/useY'
import { personColor, personColorLight } from '@/model/colors'
import type { Filter } from '@/model/filter'
import { currentPhoto, getThing, isDeleted, liveThings, resolveWho, whoName } from '@/model/ops'
import type { CategoryAbout } from '@/model/places'
import { flushPendingPhotos, prefetchPhotos, setPhotoKey } from '@/model/photos'
import { watchDocuments } from '@/model/documents'
import { watchFaces } from '@/model/faceScan'
import { flushMedia, loadMedia, onMediaMessage, pullMedia } from '@/model/mediaStore'
import { flushTexts, pullTexts } from '@/model/mediaText'
import { getRoots } from '@/model/schema'
import { syncUsage } from '@/model/usage'
import { getSync } from '@/model/sync'
import { cn } from '@/lib/utils'
import { GeoSync } from '@/components/GeoSync'
import { AiOffer } from '@/components/Ai'
import { setAiKey } from '@/model/ai'
import { requestMapCamera, type MapCamera } from '@/components/mapCamera'
import { currentSelection, selectionKey, useSelection, useUi, type SheetSnap } from '@/state/ui'
import { SheetHeader } from '@/components/SheetNav'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { useDark } from '@/hooks/useDark'

/** The map (MapLibre, ~1 MB) is only loaded when it is shown; the service worker keeps it for offline use. */
const WorldMap = lazy(() => import('@/components/WorldMap'))
const LifeTimeline = lazy(() => import('@/components/LifeTimeline').then((m) => ({ default: m.LifeTimeline })))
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
          <Input autoFocus type="password" autoComplete="current-password" className="h-10 text-base" value={key} onChange={(e) => setKey(e.target.value)} />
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

/** Where each entry of the sheet was scrolled to, so going back returns to the same spot (like iOS). */
const sheetScroll = new Map<string, number>()

/**
 * What the sheet shows: the editor of a person or organisation, several chosen ones, a connection
 * or everyone at an address. A step forward slides in from the right, a step back from the left.
 */
function EditorBody({ className }: { className?: string }) {
  const { doc, selection, history } = useApp()
  const dir = useUi((u) => u.dir)
  // editors show every change at once (typed letters, remote edits)
  useDocVersion(doc)
  const key = selectionKey(selection)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.scrollTop = sheetScroll.get(key) ?? 0
    const onScroll = () => sheetScroll.set(key, el.scrollTop)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [key])
  if (selection.kind === 'none') return null
  const animate = history.length > 1 || dir < 0
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      {/* keyed: each entry is its own page */}
      <div
        key={key}
        ref={ref}
        className={cn(
          'absolute inset-0 overflow-y-auto overscroll-contain',
          animate && 'animate-in duration-300 ease-out fade-in-0',
          animate && (dir > 0 ? 'slide-in-from-right-16' : 'slide-in-from-left-16'),
          className,
        )}
      >
        {selection.kind === 'things' && selection.ids.length === 1 && <ThingEditor key={selection.ids[0]} id={selection.ids[0]} />}
        {selection.kind === 'things' && selection.ids.length > 1 && (
          // everyone in it is chosen: rings would say nothing
          <MarkPicked value={false}>
            <MultiPanel ids={selection.ids} />
          </MarkPicked>
        )}
        {selection.kind === 'pair' && <ConnectionEditor key={selection.a + selection.b} a={selection.a} b={selection.b} />}
        {selection.kind === 'event' && <EventEditor key={selection.id} id={selection.id} />}
        {selection.kind === 'place' && <PlacePage key={selection.id} id={selection.id} />}
        {selection.kind === 'orgCategory' && <OrgCategoryPage key={selection.id} id={selection.id} />}
        {selection.kind === 'photo' && <PhotoPanel key={selection.id} id={selection.id} />}
        {selection.kind === 'adr' && <AddressPeople facet={selection.facet} parts={selection.parts} from={selection.from} />}
        {selection.kind === 'lang' && <LanguagePeople tag={selection.tag} custom={selection.custom} from={selection.from} />}
      </div>
    </div>
  )
}

/** The whole editor takes files for the one person or organisation in it: a photo or a vCard. */
function EditorDrop({ className, children }: { className: string; children: ReactNode }) {
  const { doc, selection } = useApp()
  const id = selection.kind === 'things' && selection.ids.length === 1 ? selection.ids[0] : undefined
  const t = id ? getThing(doc, id) : undefined
  return (
    <PhotoDropArea thing={t} contactId={t && !isDeleted(t) ? id : undefined} className={cn('flex flex-col', className)}>
      {children}
    </PhotoDropArea>
  )
}

/** Desktop: the card on the right. Only shown while something is selected; closing clears the way. */
const EditorPanel = memo(function EditorPanel() {
  const { selection } = useApp()
  if (selection.kind === 'none') return null
  return (
    <EditorDrop className="h-full bg-muted">
      <SheetHeader className="px-3 pt-3 pb-2" />
      <EditorBody />
    </EditorDrop>
  )
})

/** Height of the safe area at the bottom (home indicator), in px. */
function useSafeBottom() {
  const [px] = useState(() => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;visibility:hidden;height:var(--safe-b,0px)'
    document.body.appendChild(probe)
    const h = probe.getBoundingClientRect().height
    probe.remove()
    return h
  })
  return px
}

/**
 * Phone: the sheet above graph, map, statistics or list (they stay as they are underneath). It is
 * pulled between low (only its header shows), half and full height by its handle; dragging never
 * closes it, its X does.
 */
function EditorSheet() {
  const { selection, history, sheetSnap, setSheetSnap } = useApp()
  const photo = useUi((s) => s.openPhoto)
  // a photo opened from somebody's page is seen whole: that page waits until the photo is closed again
  const open = selection.kind !== 'none' && (!photo || history.some((s) => s.kind === 'photo'))
  // header: 12 + 44 + 12, and the home indicator
  const peek = Math.round(68 + useSafeBottom())
  // „Neue Person“ sits just above the pulled-down sheet
  useLayoutEffect(() => document.documentElement.style.setProperty('--sheet-peek', `${peek}px`), [peek])
  const snapPoints = useMemo(() => [peek, 0.5, 1], [peek])
  const snap = sheetSnap === 'peek' ? peek : sheetSnap === 'half' ? 0.5 : 1
  return (
    <Drawer
      open={open}
      modal={false}
      disablePointerDismissal
      snapPoints={snapPoints}
      snapPoint={snap}
      onSnapPointChange={(p, d) => {
        // pulled below its lowest point: it stays, low, instead of closing
        if (p === null) {
          d.cancel()
          return setSheetSnap('peek')
        }
        setSheetSnap(p === peek ? 'peek' : p === 0.5 ? 'half' : 'full')
      }}
      onOpenChange={(next, d) => {
        // it closes only with its X (which clears the selection), never by dragging or Escape here
        if (!next) d.cancel()
      }}
    >
      <DrawerContent
        // corners concentric with the round header buttons: their radius (22) + the gap around them (12)
        className="bg-muted pr-(--safe-r) pl-(--safe-l) shadow-[0_-4px_24px_rgba(0,0,0,0.18)]"
        // full height leaves a little of the screen above it, like iOS
        style={
          {
            '--drawer-content-height': 'calc(100dvh - var(--safe-t) - 0.75rem)',
            '--drawer-content-max-height': 'none',
            borderTopWidth: 0,
            borderTopLeftRadius: 34,
            borderTopRightRadius: 34,
          } as React.CSSProperties
        }
      >
        {/* the grip, drawn over the header so the buttons keep the same distance to top and sides */}
        <span aria-hidden className="pointer-events-none absolute top-1.5 left-1/2 z-10 h-1.5 w-9 -translate-x-1/2 rounded-full bg-foreground/25" />
        <EditorDrop className="min-h-0 flex-1">
          <SheetHeader className="p-3" />
          <EditorBody className="pb-(--safe-b)" />
        </EditorDrop>
      </DrawerContent>
    </Drawer>
  )
}

/** Keeps photos in sync: upload queued ones when online, prefetch profile pictures for offline use, follow the library. */
function PhotoSync() {
  const { doc, provider, accessKey, user } = useApp()
  const { online } = useSyncStatus()
  useEffect(() => watchDocuments(doc, user), [doc, user])
  useEffect(() => watchFaces(doc, user, accessKey), [doc, user, accessKey])
  useEffect(() => {
    if (!online) return
    void flushPendingPhotos()
    void loadMedia(accessKey).then(pullMedia).then(flushMedia).then(pullTexts).then(flushTexts)
    void syncUsage(accessKey)
    void prefetchPhotos(liveThings(doc).map(([, t]) => currentPhoto(t)).filter((x): x is string => !!x))
  }, [online, doc, accessKey])
  useEffect(() => {
    void loadMedia(accessKey)
    provider.on('custom-message', onMediaMessage)
    return () => provider.off('custom-message', onMediaMessage)
  }, [provider, accessKey])
  useEffect(() => {
    const f = () => {
      void flushPendingPhotos()
      void flushMedia().then(flushTexts)
    }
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

/** What the last press was made with (a click doesn't say so everywhere). */
let lastPointer = ''
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => (lastPointer = e.pointerType), true)

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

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
  // where the app is (views, the sheet's way, chosen people, positions): its own store, kept on
  // this device (see state/ui.ts), apart from the address book
  const selection = useSelection()
  const { navigate, replace, back, set: setUi } = useUi.getState()
  const history = useUi((u) => u.history)
  const pickedState = useUi((u) => u.picked)
  const view = useUi((u) => u.view)
  const filter = useUi((u) => u.filter)
  const listView = useUi((u) => u.listView)
  const listFilter = useUi((u) => u.listFilter)
  const listOpen = useUi((u) => u.listOpen)
  const mainView = useUi((u) => u.mainView)
  const sheetSnap = useUi((u) => u.sheetSnap)
  const setView = (v: View) => setUi({ view: v })
  const setFilter = (f: Filter) => setUi({ filter: f })
  const setListOpen = (open: boolean) => setUi({ listOpen: open })
  /** Another view: a photo that is open over the one before goes, with its panel. */
  const setMainView = (v: MainView) => {
    const { openPhoto, history } = useUi.getState()
    setUi({ mainView: v, ...(openPhoto ? { openPhoto: '', photoList: null, history: history.filter((s) => s.kind !== 'photo') } : {}) })
  }
  const setSheetSnap = (snap: SheetSnap) => setUi({ sheetSnap: snap })
  const setPicked = (next: string[]) => {
    const prev = useUi.getState().picked
    setUi({ picked: next })
    // while the panel shows exactly the chosen people, it follows the choice
    const cur = currentSelection(useUi.getState().history)
    if (cur.kind === 'things' && prev.length > 0 && sameIds(cur.ids, prev)) replace(next.length ? { kind: 'things', ids: next } : { kind: 'none' })
  }
  const togglePick = (ids: string[], on?: boolean) => {
    const cur = useUi.getState().picked
    const add = on ?? !ids.every((id) => cur.includes(id))
    setPicked(add ? [...cur, ...ids.filter((id) => !cur.includes(id))] : cur.filter((id) => !ids.includes(id)))
  }
  /**
   * A small place map was tapped: the big map turns to that spot in the background, and the
   * sheet (phone) slides down so it can be seen; it stays there to be pulled up again.
   */
  const openMap = (cam: MapCamera) => {
    requestMapCamera(cam)
    setMainView('map')
    if (!compact) return
    setListOpen(false)
    setSheetSnap('peek')
  }
  /** The family tree, at the family of `id`, scrolled to them (phone: the sheet slides down). */
  const openTree = (id: string) => {
    treeFocus.request(id)
    setUi({ treeAnchor: id })
    openDrawing('tree')
  }
  /** The organisation chart with `id`, scrolled to it. */
  const openOrgChart = (id: string) => {
    orgFocus.request(id)
    setUi({ orgAnchor: id })
    openDrawing('orgs')
  }
  const openDrawing = (view: MainView) => {
    setMainView(view)
    if (!compact) return
    setListOpen(false)
    setSheetSnap('peek')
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
  const [rolesOpen, setRolesOpen] = useState(false)
  const [placeCategories, setPlaceCategories] = useState<{ open: boolean; about: CategoryAbout }>({ open: false, about: 'org' })
  const [generationsOpen, setGenerationsOpen] = useState(false)
  // only the few checks below; list, graph and editors listen to the document themselves
  useDocVersion(doc, { throttleMs: 300 })
  const presenceStates = usePresence(provider)
  const presence: PresenceState[] = useMemo(() => presenceStates.map(([, s]) => s), [presenceStates])
  useMemo(() => setPhotoKey(accessKey), [accessKey])
  useMemo(() => setAiKey(accessKey), [accessKey])
  const [localReady, setLocalReady] = useState(sync.local.synced)
  useEffect(() => void sync.local.whenSynced.then(() => setLocalReady(true)), [sync])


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
      if (useUi.getState().history.length) navigate({ kind: 'none' })
      else setPicked([])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /**
   * With a mouse the choice ends with the next plain click, as in a file manager (it is made with
   * Cmd/Shift click); with a finger it stays until it is ended on purpose.
   */
  const endPickByMouse = () => {
    if (lastPointer === 'mouse' && useUi.getState().picked.length) setUi({ picked: [] })
  }
  // Cmd/Ctrl/Shift click adds to the chosen people (starting with the one that is open) and shows them
  const clickThing = (id: string, additive: boolean) => {
    if (!additive) {
      endPickByMouse()
      return navigate({ kind: 'things', ids: [id] })
    }
    const cur = currentSelection(useUi.getState().history)
    const picked = useUi.getState().picked
    const base = picked.length ? picked : cur.kind === 'things' ? cur.ids : []
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id]
    setUi({ picked: next })
    if (cur.kind === 'things' && cur.ids.length > 1) replace(next.length ? { kind: 'things', ids: next } : { kind: 'none' })
    else navigate(next.length ? { kind: 'things', ids: next } : { kind: 'none' })
  }

  // the sheet's way after a reload: steps to people that were deleted meanwhile are left out
  useEffect(() => {
    if (!localReady) return
    const alive = (id: string) => {
      const t = getRoots(doc).things.get(id)
      return !!t && !isDeleted(t)
    }
    const ok = (s: Selection) => (s.kind === 'things' ? s.ids.every(alive) : s.kind === 'pair' ? alive(s.a) && alive(s.b) : s.kind === 'event' || s.kind === 'place' || s.kind === 'orgCategory' ? alive(s.id) : true)
    const h = useUi.getState().history
    if (!h.every(ok)) setUi({ history: h.filter(ok) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localReady])

  // merged or deleted meanwhile (here or on another device): no longer chosen
  const pickedKey = pickedState.filter((id) => {
    const t = getRoots(doc).things.get(id)
    return t && !isDeleted(t)
  }).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const picked = useMemo(() => (pickedKey ? pickedKey.split('|') : []), [pickedKey])

  // memoised, so list, graph and editor only re-render when something they use changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ctx = useMemo<AppCtx>(() => ({
    doc,
    provider,
    status,
    user,
    accessKey,
    selection,
    select: navigate,
    history,
    back,
    sheetSnap,
    setSheetSnap,
    clickThing,
    side: 'main',
    view,
    setView,
    filter,
    setFilter,
    openCategories: () => setCategoriesOpen(true),
    openSocialServices: () => setSocialOpen(true),
    openRoles: () => setRolesOpen(true),
    openGenerations: () => setGenerationsOpen(true),
    openPlaceCategories: (about: CategoryAbout = 'org') => setPlaceCategories({ open: true, about }),
    switchUser: () => pickUser(null),
    compact,
    listOpen,
    setListOpen,
    mainView,
    setMainView,
    openMap,
    openTree,
    openOrgChart,
    picked,
    togglePick,
    clearPicked: () => setPicked([]),
    clickGround: () => {
      if (lastPointer === 'mouse' && useUi.getState().picked.length) setPicked([])
    },
  }), [doc, provider, status, user, accessKey, selection, history, sheetSnap, view, filter, compact, listOpen, mainView, picked])
  // desktop: the list is searched and filtered on its own; phone: it is one view among the others
  const listCtx = useMemo<AppCtx>(
    () => (compact ? ctx : { ...ctx, side: 'list', view: listView, setView: (v) => setUi({ listView: v }), filter: listFilter, setFilter: (f) => setUi({ listFilter: f }) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx, compact, listView, listFilter],
  )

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
              <Ctx.Provider value={listCtx}>
                {compact ? (
                  <ListPanel presence={presence} />
                ) : (
                  <div className="h-full overflow-hidden rounded-2xl shadow-lg">
                    <ListPanel presence={presence} />
                  </div>
                )}
              </Ctx.Provider>
            </aside>
          )}
          <main
            className="relative min-w-0 flex-1"
            style={
              {
                // what a view has on top of its own: below the header
                '--toolbar-top': compact ? 'calc(var(--safe-t) + 4.25rem)' : 'calc(var(--edge-t) + 3.75rem)',
                // desktop: the list floats above the left part; graph and map buttons start next to it
                '--pane-l': !compact && listOpen ? 'var(--list-w)' : '0px',
                // desktop: the editor card floats above the right part; the buttons there move left of it
                '--pane-r': !compact && editing ? 'calc(26rem + 0.75rem)' : '0px',
                // size of the round buttons floating above graph and map
                '--ctl': compact ? '2.75rem' : '3rem',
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
            {!compact && <TopBar presence={presence} onMessage={setNote} />}
            {!compact && note && <p className="absolute top-(--toolbar-top) left-1/2 z-15 -translate-x-1/2 rounded-full bg-background/90 px-3 py-1 text-xs shadow-sm backdrop-blur">{note}</p>}
            {mainView === 'map' ? (
              <Suspense fallback={<MapLoading />}>
                <WorldMap />
              </Suspense>
            ) : mainView === 'photos' ? (
              <Photos />
            ) : mainView === 'documents' ? (
              <Documents />
            ) : mainView === 'stats' ? (
              <Dashboard />
            ) : mainView === 'events' ? (
              <Events />
            ) : mainView === 'timeline' ? (
              <Suspense>
                <LifeTimeline />
              </Suspense>
            ) : mainView === 'tree' ? (
              <div className="absolute inset-0 bg-muted/30 pl-(--pane-l)">
                <FamilyTree />
              </div>
            ) : mainView === 'orgs' ? (
              <div className="absolute inset-0 bg-(--chart-ground) pl-(--pane-l)">
                <OrgChart />
              </div>
            ) : (
              // the graph only uses the space next to the list (the map reaches under it)
              <div className="absolute inset-0 bg-muted/30 pl-(--pane-l)">
                <Graph presence={presence} />
              </div>
            )}
            <BottomBar />
            <PersonMenus />
            <PhotoViewer />
            <CountViews />
            {/* desktop: a floating card above the graph, so the graph keeps its size and position */}
            {editing && !compact && (
              <aside className="absolute top-3 right-3 bottom-3 z-20 w-[26rem] max-w-[calc(100%-1.5rem)] animate-in overflow-hidden rounded-2xl shadow-lg duration-200 fade-in-0 slide-in-from-right-4">
                <EditorPanel />
              </aside>
            )}
          </main>
          {compact && <EditorSheet />}
          {compact && <SearchScreen />}
          <div className="app-corners" aria-hidden />
          <ScreenDrop />
        </div>
      )}
      <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
      <SocialServicesDialog open={socialOpen} onOpenChange={setSocialOpen} />
      <RolesDialog open={rolesOpen} onOpenChange={setRolesOpen} />
      <GenerationsDialog open={generationsOpen} onOpenChange={setGenerationsOpen} />
      <PlaceCategoriesDialog {...placeCategories} onOpenChange={(open) => setPlaceCategories((s) => ({ ...s, open }))} />
      <PhotoSync />
      {!oldFormat && !choosing && <GeoSync />}
      {!oldFormat && !choosing && <AiOffer />}
    </Ctx.Provider>
  )
}
