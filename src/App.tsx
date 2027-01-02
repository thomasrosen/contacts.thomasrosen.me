import { AddDialogs } from '@/components/AddItems'
import { localeOfPerson } from '@/model/personLocale'
import { notePerson } from '@/i18n/locale'
import { tr } from '@/i18n'
import { CloudOff, Loader } from '@/components/icons'
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CategoriesDialog } from '@/components/CategoriesDialog'
import { GenerationsDialog } from '@/components/Generations'
import { RolesDialog } from '@/components/Roles'
import { SocialServicesDialog } from '@/components/SocialServices'
import { Dashboard } from '@/components/Dashboard'
import { Graph } from '@/components/Graph'
import { OrgChart } from '@/components/OrgChart'
import { FamilyTree } from '@/components/FamilyTree'
import { orgFocus, treeFocus } from '@/components/treeFocus'
import { TasksView } from '@/components/tasks/TasksView'
import { MoneyView } from '@/components/money/MoneyView'
import { TopicsView } from '@/components/facts/Topics'
import { CARD_ROOM, Frame, PaneStage, type Role } from '@/components/Panes'
import { MiniHeader } from '@/components/MiniHeader'
import { PageView, SelectionBody, SelectionDrop, useSelectionScroll } from '@/components/PageView'
import { AppHeader, MAIN_VIEWS, TopBar } from '@/components/MainViewSwitch'
import { SearchPage } from '@/components/SearchPage'
import { Documents } from '@/components/doc/Documents'
import { Photos } from '@/components/photo/Photos'
import { PhotoViewer } from '@/components/photo/PhotoViewer'
import { toAlbums } from '@/components/photo/albums'
import { ErrorBoundary, RecoveryActions } from '@/components/Recovery'
import { useSyncStatus } from '@/components/Settings'
import { signOutAndWipe } from '@/model/sync'
import { ScreenDrop } from '@/components/ScreenDrop'
import { CountViews } from '@/components/Usage'
import { WhoAmI } from '@/components/WhoAmI'
import { InvitePage, linkOpened, MailOnCard, OwnAccount, useAccountTodo } from '@/components/Accounts'
import { AreaNotes } from '@/components/AreaNotes'
import { useViewer } from '@/hooks/useAreas'
import { useLiveLocation } from '@/hooks/useLiveLocation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { searchUpdate, useAppUpdate } from '@/model/appUpdate'
import { Ctx, useApp, type AppCtx, type MainView, type Selection, type View } from '@/context'
import { Timers } from '@/components/doc/Timers'
import { BottomBar, PickedBar, PersonMenus } from '@/components/PersonActions'
import { Picking } from '@/components/Picking'
import { contactsIn, livePicks, toggled } from '@/model/picks'
import { useAroundMe } from '@/hooks/useAroundMe'
import { useCompact } from '@/hooks/useCompact'
import { useDocVersion, usePresence, type PresenceState } from '@/hooks/useY'
import { personColor, personColorLight } from '@/model/colors'
import type { Filter } from '@/model/filter'
import { parseArea } from '@/model/area'
import { countIds } from '@/model/ids'
import { currentPhoto, getThing, idsIn, isDeleted, isShell, kindOf, linksOf, liveThings, resolveWho, whoName } from '@/model/ops'
import type { CategoryFor } from '@/model/places'
import { prefetchPhotos } from '@/model/photos'
import { nameOf } from '@/components/facts/marks'
import { meant } from '@/model/mentions'
import { nameMentions } from '@/model/writtenText'
import { setBook, watchDocuments } from '@/model/documents'
import { watchFaces } from '@/model/faceScan'
import { watchVoices } from '@/model/voiceScan'
import { isDocument } from '@/model/media'
import { goOnWithAll } from '@/model/mediaSoon'
import { filesAsk, knownMedia, loadMedia, mediaOf, newFilesGo, onMediaMessage } from '@/model/mediaStore'
import { areasForFile, refusesFileChange } from '@/model/areas/files'
import { justArrived } from '@/model/newHere'
import { retryAll } from '@/model/sending'
import { loadTexts } from '@/model/mediaText'
import { getRoots } from '@/model/schema'
import { syncUsage, textsCame } from '@/model/usage'
import { getSync } from '@/model/sync'
import { enter, exchangeOld, keepWays, lastMail, nowSignedIn, nowSignedOut, signedInSince } from '@/model/door'
import { allowedChanged, mainServer, remember, signInTo, strip } from '@/model/servers'
import { canLeave, desktop, setUpAgain } from '@/model/desktop'
import { watchThere } from '@/model/signedOut'
import { watchLimit } from '@/model/storageLimit'
import { DesktopStart } from '@/components/DesktopSettings'
import { enterError, ServerChoice, type Choice } from '@/components/Servers'
import { ask, NOT_LOADED, onServer, serverState, serverTrouble } from '@/browser/page'
import { syncGeo } from '@/model/geoCache'
import { endSplash } from '@/lib/splash'
import { LoadingScreen } from '@/components/LoadingScreen'
import { cn } from '@/lib/utils'
import { GeoSync } from '@/components/GeoSync'
import { ServerRequests } from '@/components/ServerRequests'
import { AiOffer } from '@/components/Ai'
import { aiAgain } from '@/model/ai'
import { readFactsWithAi } from '@/model/factAi'
import { requestMapCamera, type MapCamera } from '@/components/mapCamera'
import { currentSelection, panesOf, selectionKey, selectionOf, sheetUnder, useSelection, useUi, SHEET_HALF, type SheetSnap } from '@/state/ui'
import { closeSheet, SheetHeader, StepsBar } from '@/components/SheetNav'
import { edgeSwipe } from '@/components/edgeSwipe'
import { TopLayer } from '@/lib/topLayer'
import { SearchFade, TopFade, viewGround } from '@/components/TopFade'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { useDark } from '@/hooks/useDark'

/** The map (MapLibre, ~1 MB) is only loaded when it is shown; the service worker keeps it for offline use. */
const WorldMap = lazy(() => import('@/components/WorldMap'))
const Calendar = lazy(() => import('@/components/Calendar').then((m) => ({ default: m.Calendar })))
const MapLoading = () => (
  <div className="flex h-full items-center justify-center gap-2 bg-[#03050c] text-sm text-white/70">
    <Loader className="size-4 animate-spin" /> {tr('app.map-loading')}
  </div>
)


export default function App() {
  // since when somebody is signed in; who you are is chosen in the next step (WhoAmI)
  const [since, setSince] = useState(signedInSince)
  const [rejected, setRejected] = useState(false), [link, setLink] = useState(linkOpened)
  useEffect(() => {
    const look = () => setLink(linkOpened())
    addEventListener('hashchange', look)
    return () => removeEventListener('hashchange', look)
  }, [])
  /** The link was used, or it is not wanted: it stays in no address. */
  const linkDone = (now?: string) => {
    window.history.replaceState(null, '', '/')
    setLink('')
    if (now) setSince(now)
  }
  return (
    <>
      <ErrorBoundary>
        {link ? (
          <InvitePage key={link} link={link} onDone={linkDone} onLeave={() => linkDone()} />
        ) : since !== null ? (
          <Main
            since={since}
            onSignedIn={setSince}
            onSignedOut={() => {
              // the session is over: ask for the password, keep name and local data
              nowSignedOut()
              setRejected(true)
              setSince(null)
            }}
          />
        ) : desktop ? (
          <DesktopStart onDone={setSince} login={<Login rejected={rejected} onDone={setSince} />} />
        ) : (
          <Login
            rejected={rejected}
            onDone={(s) => {
              setRejected(false)
              setSince(s)
            }}
          />
        )}
      </ErrorBoundary>
      <UpdatePrompt />
    </>
  )
}

function Login({ onDone, rejected }: { onDone: (since: string) => void; rejected?: boolean }) {
  const [mail, setMail] = useState(lastMail), [password, setPassword] = useState(''), [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [server, setServer] = useState<Choice>(mainServer)
  useEffect(endSplash, [])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const { url } = server
    if (url === undefined) return setError(tr('servers.address-wrong'))
    if (busy) return
    setBusy(true)
    const found = await enter(url, password, mail.trim()).finally(() => setBusy(false))
    if (typeof found === 'string') return setError(enterError(found, mail))
    remember(strip(found))
    signInTo(found)
    onDone(nowSignedIn())
  }
  return (
    <div className="flex h-full items-center justify-center bg-muted/30 p-4">
      <form onSubmit={submit} className="grid w-full max-w-80 gap-3 rounded-2xl border bg-background p-6 shadow-sm">
        <img src="/icon.svg" alt="" className="size-12 rounded-xl" />
        <h1 className="text-lg font-semibold">{tr('common.contacts')}</h1>
        <div className="grid gap-1">
          <Label htmlFor="login-mail">{tr('common.email')}</Label>
          <Input id="login-mail" type="email" autoComplete="username" autoCapitalize="none" className="h-10 text-base" value={mail} onChange={(e) => (setMail(e.target.value), setError(''))} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="login-password">{tr('common.password')}</Label>
          <Input id="login-password" autoFocus={!!mail} type="password" autoComplete="current-password" className="h-10 text-base" value={password} onChange={(e) => (setPassword(e.target.value), setError(''))} />
        </div>
        {/* with another one what is here would no longer fit: only after signing out */}
        {!rejected && <ServerChoice value={server} onChange={(s) => (setServer(s), setError(''))} />}
        {rejected && !error && <p className="text-sm text-amber-700 dark:text-amber-400">{tr('app.signed-out')}</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy}>{tr('app.sign-in')}</Button>
        <button
          type="button"
          className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          onClick={async () => {
            if (!confirm(tr('app.reset-confirm'))) return
            await signOutAndWipe()
            location.reload()
          }}
        >
          {tr('app.trouble-reset')}
        </button>
      </form>
    </div>
  )
}

/** What the panel shows. A step forward slides in from the right, a step back from the left. */
function EditorBody({ className }: { className?: string }) {
  const { doc, selection } = useApp()
  // editors show every change at once (typed letters, remote edits)
  useDocVersion(doc)
  // a circle on the map stays the same page while it grows
  const key = selection.kind === 'area' ? `area|${parseArea(selection.id).at}` : selectionKey(selection)
  if (selection.kind === 'none') return null
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      {/* keyed: each entry is its own page */}
      <EditorPage key={key} at={key} className={className} />
    </div>
  )
}
function EditorPage({ at, className }: { at: string; className?: string }) {
  const { selection, history } = useApp(), dir = useUi((u) => u.dir), ref = useSelectionScroll(at)
  // only as it comes: one that stayed under a photo does not come in once more when that is closed
  const [comes] = useState(() => (history.length > 1 || dir < 0) && cn('animate-in duration-300 ease-out fade-in-0', dir > 0 ? 'slide-in-from-right-16' : 'slide-in-from-left-16'))
  return (
    // it scrolls up under the header, which is --head high
    <div ref={ref} data-panel className={cn('absolute inset-0 scroll-pt-(--head) overflow-y-auto overscroll-contain pt-(--head)', comes, className)}>
      <SelectionBody selection={selection} />
    </div>
  )
}

/** Desktop: the card on the right. Only there while something is open in it; closing clears the way. */
const EditorPanel = memo(function EditorPanel() {
  const { selection } = useApp()
  if (selection.kind === 'none') return null
  return (
    <SelectionDrop selection={selection} picks="panel" className="h-full bg-(--ground) [--ground:var(--muted)] [--head:4rem]">
      <SheetHeader className="px-3 pt-3 pb-2" />
      {/* in a narrow window the search reaches over its end */}
      <EditorBody className="pb-(--bar-room)" />
    </SelectionDrop>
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

const NONE: Selection = { kind: 'none' }
/** how the sheet moves (ui/drawer.tsx); what changes with its height moves along */
const ALONG = 'duration-450 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-swiping/drawer-popup:duration-0'

/**
 * Phone: the sheet above graph, map, statistics or list (they stay as they are underneath). It is
 * pulled between low (only its header shows), a little less than half, and the whole screen. Pulled
 * down from low, it is closed. `under`: a photo or file that was opened from it lies over it, and it only waits there.
 */
function EditorSheet({ home, under }: { home: HTMLElement | null; under: boolean }) {
  const { selection, sheetSnap, setSheetSnap } = useApp()
  const sheet = useRef<HTMLDivElement>(null)
  const open = selection.kind !== 'none'
  // its header stays as it is, although back says something else over the photo
  const [waits, setWaits] = useState({ under, nav: '' })
  if (waits.under !== under) setWaits({ under, nav: under ? document.documentElement.style.getPropertyValue('--nav-w') : '' })
  // header: 12 + 44 + 12, and the search with the home indicator
  // a list of places shows its first ones too, so that it is noticed next to the map
  const peek = Math.round((selection.kind === 'life' ? 180 : 68) + 48 + Math.max(12, useSafeBottom()))
  // what floats over the view sits just above the pulled-down sheet
  useLayoutEffect(() => {
    if (open || !document.documentElement.style.getPropertyValue('--sheet-peek')) document.documentElement.style.setProperty('--sheet-peek', `${peek}px`)
  }, [peek, open])
  const snapPoints = useMemo(() => [peek, SHEET_HALF, 1], [peek])
  const snap = sheetSnap === 'peek' ? peek : sheetSnap === 'half' ? SHEET_HALF : 1
  return (
    <Drawer
      open={open}
      modal={false}
      disablePointerDismissal
      snapPoints={snapPoints}
      snapPoint={snap}
      onSnapPointChange={(p, d) => {
        if (under) return d.cancel()
        if (p !== null) return setSheetSnap(p === peek ? 'peek' : p === SHEET_HALF ? 'half' : 'full')
        // flicked down: to the next rest that is lower than before and about where the finger let go, or below. Is there none, it closes (onOpenChange)
        const full = window.innerHeight, seen = full - sheet.current!.getBoundingClientRect().top + peek / 2
        const rests = [{ to: 'half', px: full * SHEET_HALF }, { to: 'peek', px: peek }] as const, now = rests.find((r) => r.to === sheetSnap)?.px ?? full
        const next = rests.filter((r) => r.px < Math.min(seen, now)).sort((a, b) => b.px - a.px)[0]
        if (!next) return
        d.cancel()
        setSheetSnap(next.to)
      }}
      onOpenChange={(next, d) => {
        if (next) return
        // Escape is for the whole app (below)
        if (d.reason === 'swipe' && !under) closeSheet(true)
        else d.cancel()
      }}
    >
      <DrawerContent
        ref={sheet}
        container={home}
        // under a photo: over everything else in the frame, its rounded corners (z-40) too, as the photo is then (FrameCorners.tsx)
        layer={under ? 'z-41' : undefined}
        data-page-sheet
        data-under={under || undefined}
        inert={under}
        // --under-screen: how much of it is below the screen (what it is made of is not passed on to what is in it)
        // --sheet-t: what its header leaves free above it, so that it ends up where the buttons of every view are: at --safe-t + 0.5rem
        // --round: corners concentric with the round header buttons: their radius (22) + the gap around them (12). None when it fills the screen
        className="bg-muted pr-(--safe-r) pl-(--safe-l) shadow-[0_-4px_24px_rgba(0,0,0,0.18)] transition-[transform,height,opacity,filter,border-radius] [--round:min(34px,var(--under-screen))] [--sheet-t:calc(max(0px,var(--safe-t)-4px-var(--under-screen))-max(0px,4px-var(--safe-t)-var(--under-screen)))] [--under-screen:max(0px,calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y,0px)))] data-ending-style:[--round:34px] data-starting-style:[--round:34px]"
        // by top and bottom, not by 100dvh: that is at times too short on an iPhone
        style={
          {
            top: 0,
            '--drawer-content-height': 'auto',
            '--drawer-content-max-height': 'none',
            borderTopWidth: 0,
            borderTopLeftRadius: 'var(--round)',
            borderTopRightRadius: 'var(--round)',
            ...(waits.nav ? { '--nav-w': waits.nav } : {}),
          } as React.CSSProperties
        }
      >
        {/* the grip, drawn over the header so the buttons keep the same distance to top and sides */}
        <span aria-hidden className={cn('pointer-events-none absolute top-[calc(var(--sheet-t)+0.375rem)] left-1/2 z-11 h-1.5 w-9 -translate-x-1/2 rounded-full bg-foreground/25 transition-[top]', ALONG)} />
        <SelectionDrop selection={selection} picks="panel" className="min-h-0 flex-1 [--ground:var(--muted)] [--head:calc(4.25rem+var(--sheet-t))]">
          <SheetHeader under={under} className={cn('p-3 pt-[calc(var(--sheet-t)+0.75rem)] transition-[padding]', ALONG)} />
          {/* its end is below the screen until it is pulled up: a finger on it does that first */}
          <EditorBody className={cn('pb-[calc(var(--bar-room)+0.5rem)] transition-[padding]', ALONG, sheetSnap !== 'full' && 'pointer-coarse:overflow-y-hidden')} />
          {/* at the end of the screen, however far the sheet is pulled up */}
          <TopFade from="bottom" className={cn('bottom-(--under-screen) z-9 h-(--bar-room) transition-[bottom]', ALONG)} />
        </SelectionDrop>
      </DrawerContent>
    </Drawer>
  )
}

/**
 * Phone: two sheets, one under an open photo or file and one over it. What a photo was opened from stays where it
 * is, so that it grows out of there and goes back into it. Whoever is mentioned on it opens in the other one.
 */
function EditorSheets({ home, lower }: { home: HTMLElement | null; /** for the one under a photo */ lower: AppCtx }) {
  const app = useApp(), { selection } = app, openPhoto = useUi((u) => u.openPhoto)
  // what is known about a photo stands below it, not in here (a document has it in here)
  const m = openPhoto ? mediaOf(openPhoto) : undefined, known = selection.kind === 'photo' && !!m && !isDocument(m)
  const now = known ? NONE : selection
  /** the one that is there without a photo */
  const [first, setFirst] = useState<0 | 1>(0), [was, setWas] = useState({ photo: !!openPhoto, over: '' })
  const over = openPhoto && now.kind !== 'none' ? selectionKey(now) : ''
  if (was.photo !== !!openPhoto || was.over !== over) {
    setWas({ photo: !!openPhoto, over })
    // what was open over the photo is taken along to where that is not: it stays, the other one goes
    if (!openPhoto && was.over && was.over === selectionKey(now)) setFirst(first ? 0 : 1)
  }
  const upper = useMemo<AppCtx>(() => ({ ...app, selection: now }), [app, now])
  const none = useMemo<AppCtx>(() => ({ ...app, selection: NONE, history: [] }), [app])
  return ([0, 1] as const).map((i) => (
    <Ctx.Provider key={i} value={!openPhoto ? (i === first ? upper : none) : i === first ? lower : upper}>
      <EditorSheet home={home} under={!!openPhoto && i === first} />
    </Ctx.Provider>
  ))
}

/** Follows what this browser's server says of the library, texts, map data and counters; has profile pictures brought here for offline. */
function PhotoSync() {
  const { doc, provider, user } = useApp()
  const { online } = useSyncStatus()
  useEffect(() => watchDocuments(doc, user), [doc, user])
  // where new photos and files go when nobody says
  useEffect(() => newFilesGo((f) => areasForFile(doc, user, f, mediaOf)), [doc, user])
  useEffect(() => filesAsk((m, p) => refusesFileChange(doc, m, p)), [doc])
  useEffect(() => nameMentions((id) => nameOf(doc, meant(doc, id) || id)), [doc])
  useEffect(() => watchFaces(doc, user), [doc, user])
  useEffect(() => watchVoices(doc, user), [doc, user])
  useEffect(() => {
    if (!online) return
    void loadMedia().then(loadTexts).then(goOnWithAll)
    if (!justArrived()) void prefetchPhotos(liveThings(doc).map(([, t]) => currentPhoto(t)).filter((x): x is string => !!x))
  }, [online, doc])
  useEffect(() => {
    const hear = (text: string) => {
      const { geo, usage, allowed } = JSON.parse(text) as { geo?: boolean; usage?: boolean; allowed?: boolean }
      if (allowed) allowedChanged()
      if (geo) void syncGeo()
      if (usage) void syncUsage()
      onMediaMessage(text)
    }
    provider.on('custom-message', hear)
    void loadMedia().then(loadTexts).then(textsCame)
    void syncUsage()
    return () => provider.off('custom-message', hear)
  }, [provider])
  useEffect(() => {
    const f = () => void retryAll()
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
      <p className="font-medium">{tr('app.new-format')}</p>
      <p className="max-w-96 text-sm text-muted-foreground">
        {online
          ? tr('app.fetching-data')
          : tr('app.converting')}
      </p>
      <RecoveryActions />
    </div>
  )
}

/**
 * This browser has nothing yet: everything is loaded from the cloud once, then the app opens. After
 * that it opens with what is here, however old.
 */
function FirstLoad() {
  const [state, setState] = useState(serverState), [trouble, setTrouble] = useState(serverTrouble), [late, setLate] = useState(false)
  useEffect(() => {
    const ends = [onServer('state', setState), onServer('failed', setTrouble), onServer('ready', () => setTrouble(''))]
    return () => ends.forEach((f) => f())
  }, [])
  const connected = state?.peers.some((p) => p.connected), loading = state && !state.peers.some((p) => p.loaded)
  // a connection takes a moment
  useEffect(() => {
    setLate(false)
    if (!connected) {
      const t = setTimeout(() => setLate(true), navigator.onLine ? 10_000 : 1500)
      return () => clearTimeout(t)
    }
  }, [connected])
  const stuck = !!trouble || (late && loading)
  // nothing works here: a new version is taken without asking
  const phase = useAppUpdate((u) => u.phase)
  useEffect(() => {
    if (trouble) void searchUpdate(true)
  }, [trouble])
  useEffect(() => {
    if (trouble && (phase === 'downloading' || phase === 'ready')) useAppUpdate.setState({ wanted: true })
  }, [trouble, phase])
  useEffect(() => {
    if (loading || stuck) endSplash()
  }, [loading, stuck])
  if (!stuck) return <LoadingScreen progress={Math.max(0.03, ...(state?.peers.map((p) => p.part) ?? []))} label={tr('app.first-load')} />
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-muted/30 p-6 text-center">
      <CloudOff className="size-8 text-muted-foreground" />
      <p className="font-medium">{trouble === NOT_LOADED ? tr('app.not-loaded') : trouble ? tr('app.database-failed') : tr('common.offline')}</p>
      <p className="max-w-96 text-sm break-words text-muted-foreground">{trouble === NOT_LOADED ? tr('app.not-loaded-about') : trouble || tr('app.first-load-offline')}</p>
      <RecoveryActions showBackups={trouble !== NOT_LOADED} showReset={trouble !== NOT_LOADED} />
    </div>
  )
}

/** What the last press was made with (a click doesn't say so everywhere). */
let lastPointer = ''
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => (lastPointer = e.pointerType), true)

/** What a view on the small card has around it: its header above, nothing over it at the sides. */
const MINI = { '--toolbar-top': '4.25rem', '--pane-l': '0px', '--pane-r': '0px', '--row-l': '0.75rem', '--row-h': '0px', '--edge-l': '0.75rem', '--edge-r': '0.75rem', '--ctl': '2.75rem' }
/** Installed on a phone: the views go up under the status bar (index.css). */
const UNDER_BAR = '(display-mode: standalone) and (pointer: coarse)'
/** The map has none of its own. */
const ground = (colour: string) => (colour === 'transparent' ? '#03050c' : colour)

/** One of the views, big or on the small card. */
function ViewBody({ view, presence }: { view: MainView; presence: PresenceState[] }) {
  switch (view) {
    case 'contacts':
    case 'files':
    case 'notes':
    case 'recipes':
    case 'facts':
      return <Documents view={view} presence={presence} />
    case 'map':
      return (
        <Suspense fallback={<MapLoading />}>
          <WorldMap />
        </Suspense>
      )
    case 'photos':
      return <Photos />
    case 'stats':
      return <Dashboard />
    case 'topics':
      return <TopicsView />
    case 'tasks':
      return <TasksView />
    case 'money':
      return <MoneyView />
    case 'search':
      return <SearchPage />
    case 'events':
      return (
        <Suspense>
          <Calendar />
        </Suspense>
      )
    default:
      return <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">{view === 'tree' ? <FamilyTree /> : view === 'orgs' ? <OrgChart /> : <Graph presence={presence} />}</div>
  }
}
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

function Main({ since, onSignedIn, onSignedOut }: { since: string; onSignedIn: (since: string) => void; onSignedOut: () => void }) {
  const sync = useMemo(() => getSync(since), [since])
  const { doc, provider, status } = sync
  // who is using the app: a person id from the network (chosen in WhoAmI)
  const [userId, setUserId] = useState<string | null>(() => localStorage.getItem('userId'))
  const [before, setBefore] = useState<string>()
  const pickUser = (id: string | null) => {
    if (!id && userId) setBefore(userId)
    if (id) localStorage.setItem('userId', id)
    else localStorage.removeItem('userId')
    setUserId(id)
  }
  const user = userId ?? ''
  // who looks at the address book, for what the app offers and under whose name changes go
  const signedInAs = useViewer(doc, user, provider)
  useLiveLocation(doc, provider, user)
  useEffect(() => {
    // only as the person the session belongs to anything arrives at the server
    if (signedInAs && getRoots(doc).things.has(signedInAs)) pickUser(signedInAs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedInAs])

  // the server of this browser says when the session is over (the password was changed, ended elsewhere, not used for 4 weeks)
  useEffect(() => {
    const onState = () => {
      const s = serverState()
      if (s?.since === since && s.peers.some((p) => p.rejected)) onSignedOut()
    }
    provider.on('state', onState)
    return () => provider.off('state', onState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, since])
  useEffect(keepWays, [since])
  useEffect(() => watchThere(120_000), [since])
  useEffect(watchLimit, [])
  // a password from an older version
  useEffect(() => {
    const go = () => void exchangeOld().then((now) => now && onSignedIn(now)).catch((err) => console.error('session', err))
    go()
    const timer = setInterval(go, 60_000)
    window.addEventListener('online', go)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', go)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const compact = useCompact()
  useEffect(() => (compact ? edgeSwipe() : undefined), [compact])
  // where the app is (views, the sheet's way, chosen people, positions): its own store, kept on
  // this device (see state/ui.ts), apart from the address book
  const selection = useSelection()
  const { navigate, replace, go, open, set: setUi } = useUi.getState()
  const history = useUi((u) => u.history)
  const pickedState = useUi((u) => u.picked)
  const view = useUi((u) => u.view)
  const filter = useUi((u) => u.filter)
  const page = useUi((u) => u.page)
  const mainView = useUi((u) => u.mainView)
  const calendar = useUi((u) => u.calendar)
  const sheetSnap = useUi((u) => u.sheetSnap)
  const setView = (v: View) => setUi({ view: v })
  const setFilter = (f: Filter) => setUi({ filter: f })
  const setMainView = (view: MainView) => {
    const u = useUi.getState()
    if (view === 'photos' && u.mainView === 'photos' && !u.page && !u.openPhoto) toAlbums()
    else go({ view })
  }
  useAroundMe(doc, filter, () => setUi({ filter: { ...useUi.getState().filter } }))
  const setSheetSnap = (snap: SheetSnap) => setUi({ sheetSnap: snap })
  /** The panel for several: people and organisations, whatever else is chosen. */
  const together = (picks: string[]): Selection => ((ids) => (ids.length ? { kind: 'things', ids } : NONE))(contactsIn(doc, picks))
  const setPicked = (next: string[]) => {
    const prev = contactsIn(doc, useUi.getState().picked)
    setUi({ picked: next })
    // while the panel shows exactly the chosen people, it follows the choice
    const cur = currentSelection(useUi.getState().history)
    if (cur.kind === 'things' && prev.length > 0 && sameIds(cur.ids, prev)) {
      const now = together(next)
      if (now.kind !== 'things' || !sameIds(now.ids, prev)) replace(now)
    }
  }
  const togglePick = (picks: string[], on?: boolean) => setPicked(toggled(useUi.getState().picked, picks, on))
  /**
   * A small place map was tapped: the big map turns to that spot, and the sheet (phone) slides
   * down so it can be seen; it stays there to be pulled up again.
   */
  const openMap = (cam: MapCamera) => {
    requestMapCamera(cam)
    setMainView('map')
  }
  /** The family tree, at the family of `id`, scrolled to them (phone: the sheet slides down). */
  const openTree = (id: string) => {
    treeFocus.request(id)
    setUi({ treeAnchor: id })
    setMainView('tree')
  }
  /** The organisation chart with `id`, scrolled to it. */
  const openOrgChart = (id: string) => {
    orgFocus.request(id)
    setUi({ orgAnchor: id })
    setMainView('orgs')
  }
  /*
   * The colour of the page itself. Safari and the browser's own bars take it: dark over the globe, so the map reaches
   * the edge without a light band. Installed on a phone every view goes up under the status bar; there iOS lays a
   * light veil of this colour over the top of the screen, so it is the colour of what stands there. Over the map it
   * follows light and dark like the clock does, or that could not be read.
   */
  const darkTop = mainView === 'map' && !page
  const dark = useDark()
  const photoOnTop = useUi((u) => u.openPhoto), seen = photoOnTop ? mediaOf(photoOnTop) : undefined
  // what is known about a photo is no sheet (EditorSheet)
  const sheetOnTop = compact && sheetSnap === 'full' && selection.kind !== 'none' && (selection.kind !== 'photo' || (!!seen && isDocument(seen)))
  const top = sheetOnTop ? 'var(--muted)' : photoOnTop ? 'light-dark(#fff, #000)' : page ? 'var(--muted)' : viewGround(mainView, calendar)
  useEffect(() => {
    const el = document.documentElement
    const color = !matchMedia(UNDER_BAR).matches ? (darkTop ? '#03050c' : dark ? '#0a0a0a' : '') : top === 'transparent' ? (dark ? '#03050c' : '#fff') : top
    el.style.backgroundColor = color
    document.body.style.backgroundColor = color
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'theme-color'
      document.head.appendChild(meta)
    }
    meta.content = color ? getComputedStyle(el).backgroundColor : '#ffffff'
  }, [darkTop, dark, top])
  const [categories, setCategories] = useState<{ open: boolean; about?: CategoryFor; id?: string }>({ open: false })
  // a short message from the settings menu (e.g. after an import) while the list is hidden
  const [note, setNote] = useState('')
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 5000)
    return () => clearTimeout(t)
  }, [note])
  const [socialOpen, setSocialOpen] = useState(false)
  const [sheets, setSheets] = useState<HTMLElement | null>(null)
  const [rolesOpen, setRolesOpen] = useState(false)
  const [generationsOpen, setGenerationsOpen] = useState(false)
  // only the few checks below; list, graph and editors listen to the document themselves
  useDocVersion(doc, { throttleMs: 300 })
  const presenceStates = usePresence(provider)
  const presence: PresenceState[] = useMemo(() => presenceStates.map(([, s]) => s), [presenceStates])
  useMemo(aiAgain, [since])
  const [localReady, setLocalReady] = useState(sync.local.synced)
  useEffect(() => {
    void sync.local.whenSynced.then(() => {
      countIds(idsIn(sync.doc))
      setLocalReady(true)
    })
  }, [sync])
  useEffect(() => {
    if (localReady) endSplash()
  }, [localReady])
  useEffect(() => (user && localReady ? readFactsWithAi(doc, user) : undefined), [doc, user, localReady])
  // the API (src/api) for the console and scripts on this device: await contacts('search', { query: 'Anna' }); `contacts.server` asks this browser's server
  useEffect(() => {
    if (!user || !localReady) return
    const api = (name?: string, input?: unknown) => import('@/api/local').then((m) => (name ? m.act(doc, user, name, input) : m.names()))
    Object.assign(window, { contacts: Object.assign(api, { server: ask }) })
    return () => void Object.assign(window, { contacts: undefined })
  }, [doc, user, localReady])


  // what others see of this session; fields only, so the note editors' cursors stay untouched
  const myName = user ? whoName(doc, user) : ''
  useEffect(() => {
    const aw = provider.awareness
    if (!user) return aw.setLocalState(null)
    if (!aw.getLocalState()) aw.setLocalState({})
    aw.setLocalStateField('user', { id: user, name: myName, color: personColor(user), colorLight: personColorLight(user) })
  }, [provider, user, myName])
  const looked = selection.kind === 'none' ? page : selection
  const focusId = looked?.kind === 'things' && looked.ids.length === 1 ? looked.ids[0] : null
  useEffect(() => {
    if (user) provider.awareness.setLocalStateField('focus', focusId)
  }, [provider, user, focusId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // not while a menu, dialog or list of suggestions is open (Escape closes that first)
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement)?.closest?.('[role=dialog],[role=menu],[role=combobox][aria-expanded=true]')) return
      // first the open panel, then the chosen people
      const u = useUi.getState()
      if (u.history.length) navigate({ kind: 'none' })
      else if (u.mini && !u.openPhoto && panesOf(u).small) u.closeSmall()
      else setPicked([])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /**
   * With a mouse the choice ends with the next plain click, as in a file manager (it is made with
   * Cmd or Ctrl click); with a finger it stays until it is ended on purpose.
   */
  const endPickByMouse = () => {
    if (lastPointer === 'mouse' && useUi.getState().picked.length) setUi({ picked: [] })
  }
  // a click with ⌘ or Ctrl does what "select" in the menu does
  const clickThing = (id: string, additive: boolean, where?: 'page') => {
    if (additive) return togglePick([id])
    endPickByMouse()
    open(selectionOf(kindOf(getThing(doc, id)), id), where)
  }

  // the way here after a reload: steps to people that were deleted meanwhile are left out
  useEffect(() => {
    if (!localReady) return
    const alive = (id: string) => {
      const t = getRoots(doc).things.get(id)
      // somebody whoever looks has nothing of can be looked at as long as a connection leads there
      return !!t && (!isDeleted(t) || (isShell(t) && linksOf(doc, id, true).length > 0))
    }
    useUi.getState().prune((s) => (s.kind === 'things' ? s.ids.every(alive) : s.kind === 'pair' ? alive(s.a) && alive(s.b) : s.kind === 'life' || s.kind === 'event' || s.kind === 'place' || s.kind === 'orgCategory' || s.kind === 'topic' || s.kind === 'task' ? alive(s.id) : true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localReady])

  // merged or deleted meanwhile (here or on another device): no longer chosen. Before the address book is there it is nobody, which must not look like all of them
  const alive = livePicks(doc, pickedState, (id) => !!knownMedia(id)?.deletedAt), pickedKey = alive.length === pickedState.length ? 'all' : alive.join(' ')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const picked = useMemo(() => alive, [pickedState, pickedKey])

  // before anything is drawn: labels say which texts are recipes
  setBook(doc)

  // memoised, so list, graph and editor only re-render when something they use changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ctx = useMemo<AppCtx>(() => ({
    doc,
    provider,
    status,
    user,
    selection,
    select: open,
    history,
    sheetSnap,
    setSheetSnap,
    clickThing,
    view,
    setView,
    filter,
    setFilter,
    openCategories: (about, id) => setCategories({ open: true, about, id }),
    openSocialServices: () => setSocialOpen(true),
    openRoles: () => setRolesOpen(true),
    openGenerations: () => setGenerationsOpen(true),
    switchUser: () => pickUser(null),
    compact,
    mainView,
    setMainView,
    openMap,
    openTree,
    openOrgChart,
    picked,
    togglePick,
    setPicked,
    clearPicked: () => setPicked([]),
    clickGround: () => {
      if (lastPointer === 'mouse' && useUi.getState().picked.length) setPicked([])
    },
  }), [doc, provider, status, user, selection, history, sheetSnap, view, filter, compact, mainView, picked])
  const shown = page, editing = selection.kind !== 'none'
  // desktop: a view on the small card (a photo lies over it)
  const pageDir = useUi((u) => u.pageDir), openPhoto = useUi((u) => u.openPhoto), mini = useUi((u) => u.mini), sideKept = useUi((u) => u.side)
  const small = !compact && !editing && !openPhoto && mini && (page || mini !== mainView) ? mini : null
  const side = openPhoto ? 'right' : sideKept, cardAt = !compact && (small || editing) ? side : null
  // phone: what is open over a view stays so under a photo, and what it shows of that too
  const past = useUi((u) => u.past), under = useMemo(() => (compact ? sheetUnder({ openPhoto, past, mainView, page }) : null), [compact, openPhoto, past, mainView, page])
  const belowPhoto = useMemo<AppCtx>(() => ({ ...ctx, selection: under?.sheet ?? NONE, history: under ? [under.sheet] : [], sheetSnap: under?.snap ?? sheetSnap }), [ctx, under, sheetSnap])
  const views = MAIN_VIEWS.map((v) => v.key).filter((v) => v === mainView || v === small)
  const layout = [shown ? selectionKey(shown) : mainView, cardAt, small ?? (editing ? selectionKey(selection) : '')].join(' > ')
  // what is open next to it is what is chosen in a view on the card; nothing lies over that one
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const smallCtx = useMemo<AppCtx>(() => ({ ...ctx, selection: page ?? NONE, mainView: mini ?? mainView, small: true }), [ctx, page, mini])

  // the chosen person may have been merged into another one (follow it) or deleted (choose again)
  const synced = provider.synced || status.lastSyncAt > 0
  const me = userId ? resolveWho(doc, userId) : ''
  useEffect(() => {
    if (userId && me && me !== userId && getRoots(doc).things.has(me)) pickUser(me)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, userId])
  // the app speaks the language of whoever uses it; what they change later counts from the next start
  const here = !!me && getRoots(doc).things.has(me)
  useEffect(() => {
    if (here && notePerson(localeOfPerson(getRoots(doc).things.get(me)))) location.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, here])
  // by the object alone: whoever it is may see nothing that is entered about themselves
  const meMissing = !!userId && localReady && synced && (!getRoots(doc).things.has(me) || !!getRoots(doc).things.get(me)?.get('deletedAt'))
  const choosing = !userId || meMissing
  // whoever has no account yet makes it before anything else
  const [todo, setTodo] = useAccountTodo(doc, choosing ? '' : me)
  /** To whoever it was, or to where the servers are chosen. */
  const backFromWho = async () => {
    if (before && !userId && getRoots(doc).things.has(before) && !isDeleted(getRoots(doc).things.get(before))) return pickUser(before)
    if (!(await canLeave()) && !confirm(tr('app.reset-confirm'))) return
    await signOutAndWipe()
    if (desktop) setUpAgain()
    location.reload()
  }

  // old-format data only (the server converts it; things appear with the first sync)
  const oldFormat = localReady && getRoots(doc).things.size === 0 && doc.getMap('persons').size > 0

  const card = (
    <Frame key="card" name={`page|${selectionKey(selection)}${page && selectionKey(page) === selectionKey(selection) ? '|edit' : ''}`} role="small" side={side} className={cn(openPhoto && 'animate-in duration-200 fade-in-0 slide-in-from-right-4')}>
      <EditorPanel />
    </Frame>
  )
  return (
    <Ctx.Provider value={ctx}>
      {!localReady ? (
        <FirstLoad />
      ) : oldFormat ? (
        <WaitingForServer />
      ) : choosing ? (
        <WhoAmI doc={doc} loading={!synced} onPick={pickUser} onBack={backFromWho} />
      ) : todo ? (
        <OwnAccount onDone={() => setTodo(undefined)} onOther={() => pickUser(null)} />
      ) : (
        <div className="app-frame flex overflow-hidden" /* see index.css: reaches under the status bar and Safari's bars */>
          <main
            className="relative min-w-0 flex-1"
            style={
              {
                '--ground': viewGround(mainView, calendar),
                // what a view has on top of its own: below the header
                '--toolbar-top': compact ? 'calc(var(--safe-t) + 4.25rem)' : 'calc(var(--edge-t) + 3.75rem)',
                // desktop: the small card floats above the left or the right part; what is there moves out of its way
                '--pane-l': cardAt === 'left' ? CARD_ROOM : '0px',
                '--pane-r': cardAt === 'right' ? CARD_ROOM : '0px',
                // size of the round buttons floating above graph and map
                '--ctl': compact ? '2.75rem' : '3rem',
              } as React.CSSProperties
            }
          >
            {!compact && <TopBar page={page} />}
            {note && <p className="absolute top-(--toolbar-top) left-1/2 z-15 -translate-x-1/2 rounded-full bg-background/90 px-3 py-1 text-xs shadow-sm backdrop-blur">{note}</p>}
            <PaneStage back={pageDir < 0} still={compact || !!openPhoto} layout={layout} style={{ '--card-l': cardAt === 'left' ? 26.75 : 0, '--card-r': cardAt === 'right' ? 26.75 : 0, '--card-ease': 'cubic-bezier(0.3, 0.75, 0.1, 1)', background: ground(page ? 'var(--muted)' : viewGround(mainView, calendar)) } as React.CSSProperties}>
              {views.map((v) => {
                const role: Role = v === small ? 'small' : shown || v !== mainView || small === v ? 'under' : 'big'
                return (
                  <Frame key={v} name={`view|${v}`} role={role} side={side} style={{ '--ground': viewGround(v, calendar), ...(role === 'small' ? MINI : undefined), ...(role !== 'big' && !compact ? { background: ground(viewGround(v, calendar)) } : undefined) } as React.CSSProperties}>
                    {role === 'small' && <MiniHeader view={v} side={side} />}
                    <div className="absolute inset-0 isolate" data-picks={role === 'big' ? 'view' : role === 'small' ? 'list' : undefined}>
                      <Ctx.Provider value={role === 'small' ? smallCtx : under ? belowPhoto : ctx}>
                        <ViewBody view={v} presence={presence} />
                      </Ctx.Provider>
                      {/* over what scrolls, under the buttons a view has itself (z-10) */}
                      <TopFade className="z-9 h-(--toolbar-top)" />
                      <SearchFade />
                    </div>
                  </Frame>
                )
              })}
              {/* under a page it is there as the view is, and seen with it while that is swiped away (edgeSwipe.ts) */}
              {compact && (
                <div data-role={page ? 'under' : undefined} inert={!!page} className={cn('pointer-events-none absolute inset-x-0 top-0 z-1 pt-[calc(var(--safe-t)+0.5rem)] pr-(--edge-r) pl-(--edge-l)', page ? 'invisible' : '[&_button]:pointer-events-auto')}>
                  <AppHeader />
                </div>
              )}
              {shown && (
                <Frame key="page" name={`page|${selectionKey(shown)}`} role="big" side={side}>
                  <PageView page={shown} />
                </Frame>
              )}
              {/* desktop: a floating card above what is big, which keeps its size and position and makes room for it */}
              {editing && !compact && !openPhoto && card}
            </PaneStage>
            {/* next to a photo it lies over that one, too */}
            {editing && !compact && openPhoto && card}
            <PickedBar />
            <PersonMenus />
            <Picking />
            <AddDialogs />
            <PhotoViewer />
            <Timers />
            <CountViews shown={shown} />
          </main>
          <div className="app-corners" aria-hidden />
          <ScreenDrop />
          {/* in the frame, so that a photo in it can lie over a sheet */}
          {compact && <div ref={setSheets} className="contents" />}
          {compact && sheets && <EditorSheets home={sheets} lower={belowPhoto} />}
        </div>
      )}
      {localReady && !oldFormat && !choosing && !todo && (
        <TopLayer>
          <StepsBar />
          <BottomBar onMessage={setNote} />
        </TopLayer>
      )}
      <CategoriesDialog {...categories} onOpenChange={(open) => setCategories((s) => ({ ...s, open }))} />
      <SocialServicesDialog open={socialOpen} onOpenChange={setSocialOpen} />
      <RolesDialog open={rolesOpen} onOpenChange={setRolesOpen} />
      <GenerationsDialog open={generationsOpen} onOpenChange={setGenerationsOpen} />
      {localReady && <PhotoSync />}
      {localReady && <AreaNotes />}
      {localReady && !oldFormat && !choosing && <GeoSync />}
      {localReady && !oldFormat && !choosing && <ServerRequests />}
      {synced && !oldFormat && !choosing && !todo && <MailOnCard />}
      {localReady && !oldFormat && !choosing && <AiOffer />}
    </Ctx.Provider>
  )
}
