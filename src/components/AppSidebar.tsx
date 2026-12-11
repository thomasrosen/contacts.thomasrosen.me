import { Filter as FilterIcon, LogOut, Plus, Star, Tags, Trash2, Users, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { useApp, type View } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { filteredPersonIds } from '@/model/filter'
import { createPerson, displayName, firstValue, liveCategories, seedExample } from '@/model/ops'
import { hasPendingPhotos } from '@/model/photos'
import { getRoots } from '@/model/schema'
import { signOutAndWipe } from '@/model/sync'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { PersonAvatar } from './PersonAvatar'
import { PresenceDots } from './PresenceDots'

const VIEWS: { key: View; title: string; icon: typeof Users }[] = [
  { key: 'all', title: 'Alle Kontakte', icon: Users },
  { key: 'core', title: 'Kernmitglieder', icon: Star },
  { key: 'trash', title: 'Papierkorb', icon: Trash2 },
]

export function AppSidebar({ presence, online }: { presence: PresenceState[]; online: boolean }) {
  const { doc, user, view, setView, filter, setFilter, selection, select, clickPerson, openCategories } = useApp()
  const { setOpen, isMobile, setOpenMobile } = useSidebar()
  const { persons, core } = getRoots(doc)
  const selected = selection.kind === 'persons' ? selection.ids : []

  const ids = filteredPersonIds(doc, filter, view === 'trash')
    .filter((id) => (view === 'trash' ? !!persons.get(id)!.get('deletedAt') : view === 'core' ? core.has(id) : true))
    .map((id) => ({ id, p: persons.get(id)!, name: displayName(persons.get(id)) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
  const hasAny = [...persons.values()].some((p) => !p.get('deletedAt'))
  const viewTitle = VIEWS.find((v) => v.key === view)!.title
  const cats = liveCategories(doc)
  const filtering = !!filter.categories.length

  return (
    <Sidebar collapsible="icon" className="overflow-hidden *:data-[sidebar=sidebar]:flex-row [&_[data-sidebar-inner]]:flex-row">
      {/* icon rail */}
      <Sidebar collapsible="none" className="w-[calc(var(--sidebar-width-icon)+1px)]! border-r">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" className="h-8 p-0" onClick={() => setOpen(true)}>
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                  <img src="/icon.svg" alt="" className="size-8 rounded-lg" />
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">Kontakte</span>
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent className="px-0">
              <SidebarMenu>
                {VIEWS.map((v) => (
                  <SidebarMenuItem key={v.key}>
                    <SidebarMenuButton
                      tooltip={{ children: v.title, hidden: false }}
                      aria-label={v.title}
                      isActive={view === v.key}
                      className="px-2"
                      onClick={() => {
                        setView(v.key)
                        setOpen(true)
                      }}
                    >
                      <v.icon />
                      <span>{v.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
                <SidebarMenuItem>
                  <SidebarMenuButton tooltip={{ children: 'Kategorien', hidden: false }} className="px-2" onClick={openCategories}>
                    <Tags />
                    <span>Kategorien</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <NavUser user={user} online={online} />
        </SidebarFooter>
      </Sidebar>

      {/* contact list */}
      <Sidebar collapsible="none" className="flex min-w-0 flex-1">
        <SidebarHeader className="gap-3 border-b p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-base font-medium text-foreground">{viewTitle}</div>
            <span className="text-xs text-muted-foreground tabular-nums">{ids.length}</span>
            <div className="ml-auto flex gap-1">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant={filtering ? 'secondary' : 'ghost'} size="icon-sm" title="Nach Kategorie filtern" />}
                >
                  <FilterIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuGroup>
                  <DropdownMenuLabel>Nach Verbindung filtern</DropdownMenuLabel>
                  {cats.map(([id, c]) => (
                    <DropdownMenuCheckboxItem
                      key={id}
                      checked={filter.categories.includes(id)}
                      closeOnClick={false}
                      onCheckedChange={(v) =>
                        setFilter({ ...filter, categories: v ? [...filter.categories, id] : filter.categories.filter((x) => x !== id) })
                      }
                    >
                      <Dot color={c.get('color') as string} />
                      {c.get('label') as string}
                    </DropdownMenuCheckboxItem>
                  ))}
                  </DropdownMenuGroup>
                  {filtering && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setFilter({ ...filter, categories: [] })}>
                        <X /> Filter zurücksetzen
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                size="icon-sm"
                title="Neue Person"
                onClick={() => {
                  const id = createPerson(doc, user)
                  setView('all')
                  select({ kind: 'persons', ids: [id] })
                  if (isMobile) setOpenMobile(false)
                }}
              >
                <Plus />
              </Button>
            </div>
          </div>
          <SidebarInput placeholder="Name suchen…" value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} />
          {filtering && (
            <div className="flex flex-wrap gap-1">
              {filter.categories.map((id) => {
                const c = getRoots(doc).categories.get(id)
                return (
                  <button
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full bg-sidebar-accent px-2 py-0.5 text-xs"
                    onClick={() => setFilter({ ...filter, categories: filter.categories.filter((x) => x !== id) })}
                  >
                    <Dot color={(c?.get('color') as string) ?? '#999'} className="size-2" />
                    {(c?.get('label') as string) ?? '?'}
                    <X className="size-3 opacity-60" />
                  </button>
                )
              })}
            </div>
          )}
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup className="px-0 py-1">
            <SidebarGroupContent>
              {ids.map(({ id, p, name }) => {
                const sub = firstValue(p, 'org') || firstValue(p, 'nickname')
                return (
                  <button
                    key={id}
                    className={cn(
                      'flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                      selected.includes(id) && 'bg-sidebar-accent',
                    )}
                    onClick={(e) => {
                      clickPerson(id, e.metaKey || e.ctrlKey || e.shiftKey)
                      if (isMobile && !(e.metaKey || e.ctrlKey || e.shiftKey)) setOpenMobile(false)
                    }}
                  >
                    <PersonAvatar person={p} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 truncate font-medium">
                        <span className="truncate">{name}</span>
                        {core.has(id) && <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />}
                      </span>
                      {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                    </span>
                    <PresenceDots who={presence.filter((s) => s.focus === id)} />
                  </button>
                )
              })}
              {view === 'all' && !hasAny && (
                <div className="grid gap-2 p-4 text-sm text-muted-foreground">
                  Noch keine Kontakte.
                  <Button variant="outline" size="sm" onClick={() => seedExample(doc, user)}>
                    Beispieldaten anlegen
                  </Button>
                </div>
              )}
              {hasAny && ids.length === 0 && <p className="p-4 text-sm text-muted-foreground">Keine Treffer.</p>}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
    </Sidebar>
  )
}

function NavUser({ user, online }: { user: string; online: boolean }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const risky = !online || hasPendingPhotos()
  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="h-8 p-0" tooltip={{ children: user, hidden: false }} />}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground">
                {user.slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate text-sm font-medium">{user}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="end" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="font-normal">
                  Angemeldet als <span className="font-medium">{user}</span>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
                <LogOut /> Abmelden
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Abmelden?</DialogTitle>
            <DialogDescription>
              Alle Daten werden von diesem Gerät gelöscht. Auf dem Server bleibt alles erhalten.
            </DialogDescription>
          </DialogHeader>
          {risky && (
            <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
              {online ? 'Es werden noch Fotos hochgeladen.' : 'Du bist offline.'} Noch nicht übertragene Änderungen gehen verloren.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Abbrechen
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                await signOutAndWipe()
                location.reload()
              }}
            >
              Abmelden und lokal löschen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
