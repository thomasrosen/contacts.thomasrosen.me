import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { AppSidebar } from '@/components/AppSidebar'
import { CategoriesDialog } from '@/components/Categories'
import { ConnectionEditor, MultiPanel } from '@/components/ConnectionEditor'
import { Graph } from '@/components/Graph'
import { Header, useSyncStatus } from '@/components/Header'
import { PersonEditor } from '@/components/PersonEditor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sidebar, SidebarContent, SidebarInset, SidebarProvider, useSidebar } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { Ctx, LeftSidebarCtx, useApp, type Filter, type Selection, type View } from '@/context'
import { useDocVersion, usePresence, type PresenceState } from '@/hooks/useY'
import { currentPhoto } from '@/model/ops'
import { flushPendingPhotos, prefetchPhotos, setPhotoKey } from '@/model/photos'
import { getRoots } from '@/model/schema'
import { getSync } from '@/model/sync'

const COLORS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777']

export default function App() {
  const [session, setSession] = useState(() => {
    const user = localStorage.getItem('user')
    return user ? { user, key: localStorage.getItem('key') ?? '' } : null
  })
  return (
    <>
      {session ? <Main user={session.user} accessKey={session.key} /> : <Login onDone={(s) => setSession(s)} />}
      <UpdatePrompt />
    </>
  )
}

function Login({ onDone }: { onDone: (s: { user: string; key: string }) => void }) {
  const [user, setUser] = useState('')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user.trim()) return setError('Bitte einen Namen eingeben.')
    try {
      const res = await fetch(`/api/check?key=${encodeURIComponent(key)}`)
      if (res.status === 401) return setError('Passwort falsch.')
    } catch {
      // offline: accept, sync starts once online
    }
    localStorage.setItem('user', user.trim())
    localStorage.setItem('key', key)
    onDone({ user: user.trim(), key })
  }
  return (
    <div className="flex h-full items-center justify-center bg-muted/30 p-4">
      <form onSubmit={submit} className="grid w-full max-w-80 gap-3 rounded-2xl border bg-background p-6 shadow-sm">
        <img src="/icon.svg" alt="" className="size-12 rounded-xl" />
        <h1 className="text-lg font-semibold">Kontakte</h1>
        <div className="grid gap-1">
          <Label>Dein Name</Label>
          <Input autoFocus value={user} onChange={(e) => setUser(e.target.value)} placeholder="z. B. Thomas" />
        </div>
        <div className="grid gap-1">
          <Label>Gemeinsames Passwort</Label>
          <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit">Los</Button>
      </form>
    </div>
  )
}

/** Exposes the outer (left) sidebar's toggle to components inside the inner (right) provider. */
function LeftBridge({ children }: { children: ReactNode }) {
  const { toggleSidebar, setOpenMobile } = useSidebar()
  const value = useMemo(() => ({ toggle: toggleSidebar, closeMobile: () => setOpenMobile(false) }), [toggleSidebar, setOpenMobile])
  return <LeftSidebarCtx.Provider value={value}>{children}</LeftSidebarCtx.Provider>
}

function EditorSidebar() {
  const { selection } = useApp()
  const { isMobile, setOpen, setOpenMobile } = useSidebar()
  const key = selection.kind === 'persons' ? selection.ids.join(',') : selection.kind === 'connection' ? selection.id : ''
  // open the details panel whenever something gets selected
  useEffect(() => {
    if (!key) {
      if (isMobile) setOpenMobile(false)
      return
    }
    if (isMobile) setOpenMobile(true)
    else setOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return (
    <Sidebar side="right" collapsible="offcanvas" className="border-l">
      <SidebarContent className="bg-muted/40">
        {selection.kind === 'persons' && selection.ids.length === 1 && <PersonEditor key={selection.ids[0]} id={selection.ids[0]} />}
        {selection.kind === 'persons' && selection.ids.length > 1 && <MultiPanel ids={selection.ids} />}
        {selection.kind === 'connection' && <ConnectionEditor key={selection.id} id={selection.id} />}
        {selection.kind === 'none' && (
          <div className="flex h-full flex-col items-center justify-center gap-1 p-6 text-center text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Nichts ausgewählt</p>
            <p>⌘-Klick wählt mehrere aus.</p>
          </div>
        )}
      </SidebarContent>
    </Sidebar>
  )
}

/** Keeps photos in sync: upload queued ones when online, prefetch current ones for offline use. */
function PhotoSync() {
  const { doc } = useApp()
  const { online } = useSyncStatus()
  useEffect(() => {
    if (!online) return
    void flushPendingPhotos()
    const ids = [...getRoots(doc).persons.values()].map((p) => currentPhoto(p)).filter((x): x is string => !!x)
    void prefetchPhotos(ids)
  }, [online, doc])
  useEffect(() => {
    const f = () => void flushPendingPhotos()
    window.addEventListener('online', f)
    return () => window.removeEventListener('online', f)
  }, [])
  return null
}

function Main({ user, accessKey }: { user: string; accessKey: string }) {
  const sync = useMemo(() => getSync(accessKey), [accessKey])
  const { doc, provider } = sync
  const [selection, setSelection] = useState<Selection>({ kind: 'none' })
  const [view, setView] = useState<View>('all')
  const [filter, setFilter] = useState<Filter>({ query: '', categories: [] })
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  useDocVersion(doc)
  const presence: PresenceState[] = usePresence(provider).map(([, s]) => s)
  useMemo(() => setPhotoKey(accessKey), [accessKey])

  useEffect(() => {
    const color = COLORS[[...user].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]
    const focus = selection.kind === 'persons' && selection.ids.length === 1 ? selection.ids[0] : selection.kind === 'connection' ? selection.id : null
    provider.awareness.setLocalState({ user: { name: user, color }, focus })
  }, [provider, user, selection])

  const clickPerson = (id: string, additive: boolean) =>
    setSelection((cur) => {
      if (!additive) return { kind: 'persons', ids: [id] }
      const ids = cur.kind === 'persons' ? cur.ids : []
      const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
      return next.length ? { kind: 'persons', ids: next } : { kind: 'none' }
    })

  const ctx = {
    doc,
    provider,
    user,
    accessKey,
    selection,
    select: setSelection,
    clickPerson,
    view,
    setView,
    filter,
    setFilter,
    openCategories: () => setCategoriesOpen(true),
  }

  return (
    <Ctx.Provider value={ctx}>
      <TooltipProvider>
        <SidebarProvider shortcut="b" cookieName="sidebar_left" className="h-svh" style={{ '--sidebar-width': '340px' } as CSSProperties}>
          <LeftBridge>
            <AppSidebar presence={presence} online={provider.wsconnected} />
            <SidebarInset className="h-svh min-w-0 overflow-hidden">
              <SidebarProvider
                shortcut="i"
                cookieName="sidebar_right"
                defaultOpen={false}
                className="h-full min-h-0"
                style={{ '--sidebar-width': '26rem' } as CSSProperties}
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <Header presence={presence} />
                  <div className="min-h-0 flex-1">
                    <Graph presence={presence} />
                  </div>
                </div>
                <EditorSidebar />
              </SidebarProvider>
            </SidebarInset>
          </LeftBridge>
        </SidebarProvider>
        <CategoriesDialog open={categoriesOpen} onOpenChange={setCategoriesOpen} />
        <PhotoSync />
      </TooltipProvider>
    </Ctx.Provider>
  )
}
