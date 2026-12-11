import { Building2, Check, ChevronDown, Filter as FilterIcon, Network, Plus, Star, Trash2, User, Users, X } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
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
import { Input } from '@/components/ui/input'
import { useApp, type View } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { EMPTY_FILTER, filteredIds, filterActive } from '@/model/filter'
import { categoryOf, createThing, displayName, kindOf, liveCategories, liveThings, orgSummary, seedExample, val } from '@/model/ops'
import { getRoots, KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { PresenceDots } from './PresenceDots'
import { SyncStatus, UserMenu } from './Settings'
import { ThingAvatar } from './ThingAvatar'

/** first letter for the A–Z sections (accents folded, other characters under #) */
const initialOf = (name: string) => {
  const c = name.replace(/^@/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase()
  return /[A-Z]/.test(c) ? c : '#'
}

const VIEWS: { key: View; title: string; icon: typeof Users }[] = [
  { key: 'all', title: 'Alle Kontakte', icon: Users },
  { key: 'trash', title: 'Papierkorb', icon: Trash2 },
]

export function ListPanel({ presence }: { presence: PresenceState[] }) {
  const { doc, user, view, setView, filter, setFilter, selection, select, clickThing, setListOpen } = useApp()
  const { things, core } = getRoots(doc)
  const [message, setMessage] = useState('')
  const selected = selection.kind === 'things' ? selection.ids : []
  const trash = view === 'trash'

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 5000)
    return () => clearTimeout(t)
  }, [message])

  const items = filteredIds(doc, filter, { trash })
    .map((id) => ({ id, t: things.get(id)!, name: displayName(things.get(id)) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
  const hasAny = liveThings(doc).some(([, t]) => [KIND.person, KIND.org].includes(kindOf(t) as 'person'))
  const viewInfo = VIEWS.find((v) => v.key === view)!
  const cats = liveCategories(doc)

  const create = (kind: string) => {
    const id = createThing(doc, user, kind)
    setView('all')
    select({ kind: 'things', ids: [id] })
  }

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="grid gap-2.5 border-b p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger className="-ml-1 flex h-10 min-w-0 items-center gap-2 rounded-lg px-2 text-lg font-semibold hover:bg-sidebar-accent">
              <viewInfo.icon className="size-5 text-muted-foreground" />
              <span className="truncate">{viewInfo.title}</span>
              <ChevronDown className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56">
              {VIEWS.map((v) => (
                <DropdownMenuItem key={v.key} className="py-2.5 text-base" onClick={() => setView(v.key)}>
                  <v.icon /> <span className="flex-1">{v.title}</span>
                  {view === v.key && <Check />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="text-sm text-muted-foreground tabular-nums">{items.length}</span>
          <div className="ml-auto flex gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button size="icon-lg" className="size-10" title="Neu" />}>
                <Plus className="size-5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem className="py-2.5 text-base" onClick={() => create(KIND.person)}>
                  <User /> Neue Person
                </DropdownMenuItem>
                <DropdownMenuItem className="py-2.5 text-base" onClick={() => create(KIND.org)}>
                  <Building2 /> Neue Organisation
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" className="h-10 gap-1.5 px-3" title="Graph anzeigen" onClick={() => setListOpen(false)}>
              <Network className="size-4" /> Graph
            </Button>
          </div>
        </div>
        <div className="flex gap-2">
          <Input className="h-10 min-w-0 flex-1 bg-background text-base" placeholder="Name suchen…" value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant={filterActive(filter) ? 'secondary' : 'outline'} size="icon-lg" className="size-10 shrink-0" title="Filter" />}>
              <FilterIcon className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Anzeigen</DropdownMenuLabel>
                <DropdownMenuCheckboxItem checked={filter.coreOnly} closeOnClick={false} onCheckedChange={(v) => setFilter({ ...filter, coreOnly: v })}>
                  <Star /> Nur Kernmitglieder
                </DropdownMenuCheckboxItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Nach Verbindung</DropdownMenuLabel>
                {cats.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={filter.categories.includes(c.id)}
                    closeOnClick={false}
                    onCheckedChange={(v) => setFilter({ ...filter, categories: v ? [...filter.categories, c.id] : filter.categories.filter((x) => x !== c.id) })}
                  >
                    <Dot color={c.color} />
                    {c.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
              {filterActive(filter) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setFilter({ ...EMPTY_FILTER, query: filter.query, showOrgs: filter.showOrgs })}>
                    <X /> Filter zurücksetzen
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {filterActive(filter) && (
          <div className="flex flex-wrap gap-1">
            {filter.coreOnly && <Chip onRemove={() => setFilter({ ...filter, coreOnly: false })}>Kernmitglieder</Chip>}
            {filter.categories.map((id) => {
              const c = categoryOf(doc, id)
              return (
                <Chip key={id} onRemove={() => setFilter({ ...filter, categories: filter.categories.filter((x) => x !== id) })}>
                  <Dot color={c.color} className="size-2" /> {c.label}
                </Chip>
              )
            })}
          </div>
        )}
        {message && <p className="text-xs text-muted-foreground">{message}</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {items.map(({ id, t, name }, i) => {
          const letter = initialOf(name)
          const header = i === 0 || initialOf(items[i - 1].name) !== letter
          const org = kindOf(t) === KIND.org
          const sub = org ? 'Organisation' : orgSummary(doc, id) || val(t, 'org') || val(t, 'nickname')
          const isSel = selected.includes(id)
          return (
            <Fragment key={id}>
            {header && (
              <div className="sticky top-0 z-10 mt-1 bg-sidebar/95 px-4 py-1 text-xs font-semibold text-muted-foreground backdrop-blur first:mt-0">{letter}</div>
            )}
            <button
              className={cn(
                'mx-1.5 flex w-[calc(100%-0.75rem)] items-center gap-3 rounded-lg px-2 py-2 text-left text-[15px]',
                isSel ? 'bg-blue-600 text-white' : 'hover:bg-sidebar-accent',
              )}
              onClick={(e) => clickThing(id, e.metaKey || e.ctrlKey || e.shiftKey)}
            >
              <ThingAvatar thing={t} size={38} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 font-medium">
                  <span className="truncate">{name}</span>
                  {core.has(id) && <Star className={cn('size-3 shrink-0', isSel ? 'fill-white text-white' : 'fill-amber-400 text-amber-400')} />}
                </span>
                {sub && <span className={cn('block truncate text-xs', isSel ? 'text-white/80' : 'text-muted-foreground')}>{sub}</span>}
              </span>
              <PresenceDots who={presence.filter((s) => s.focus === id)} />
            </button>
            </Fragment>
          )
        })}
        {!trash && !hasAny && (
          <div className="grid gap-2 p-4 text-sm text-muted-foreground">
            Noch keine Kontakte.
            <Button variant="outline" size="sm" onClick={() => seedExample(doc, user)}>
              Beispieldaten anlegen
            </Button>
          </div>
        )}
        {(hasAny || trash) && items.length === 0 && <p className="p-4 text-sm text-muted-foreground">{trash ? 'Der Papierkorb ist leer.' : 'Keine Treffer.'}</p>}
      </div>

      <div className="grid gap-1 border-t p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <SyncStatus presence={presence} />
        <UserMenu onMessage={setMessage} />
      </div>
    </div>
  )
}

function Chip({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return (
    <button className="inline-flex items-center gap-1 rounded-full bg-sidebar-accent px-2 py-0.5 text-xs" onClick={onRemove}>
      {children}
      <X className="size-3 opacity-60" />
    </button>
  )
}
