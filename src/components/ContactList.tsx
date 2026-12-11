import { Plus, Search, Star, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useApp } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { createPerson, displayName, seedExample } from '@/model/ops'
import { getRoots } from '@/model/schema'
import { cn } from '@/lib/utils'
import { PresenceDots } from './PresenceDots'

export function ContactList({ presence }: { presence: PresenceState[] }) {
  const { doc, user, selection, select, clickPerson } = useApp()
  const { persons, core } = getRoots(doc)
  const [query, setQuery] = useState('')
  const [showTrash, setShowTrash] = useState(false)
  const selected = selection.kind === 'persons' ? selection.ids : []

  const all = [...persons.entries()].map(([id, p]) => ({ id, p, name: displayName(p), org: (p.get('org') as string) ?? '' }))
  const q = query.trim().toLowerCase()
  const visible = all
    .filter((x) => !x.p.get('deletedAt') === !showTrash)
    .filter((x) => !q || x.name.toLowerCase().includes(q) || x.org.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
  const trashCount = all.filter((x) => x.p.get('deletedAt')).length

  return (
    <aside className="flex h-full min-h-0 flex-col border-r">
      <div className="flex gap-2 p-3">
        <div className="relative flex-1">
          <Search className="absolute top-2 left-2 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Suchen…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button
          size="icon"
          title="Neue Person"
          onClick={() => {
            const id = createPerson(doc, user, '')
            setShowTrash(false)
            select({ kind: 'persons', ids: [id] })
          }}
        >
          <Plus />
        </Button>
      </div>
      <p className="px-3 pb-2 text-xs text-muted-foreground">
        {showTrash ? 'Papierkorb' : `${visible.length} Kontakte`} · ⌘/Shift-Klick für Mehrfachauswahl
      </p>
      <ScrollArea className="min-h-0 flex-1">
        <ul className="px-2 pb-2">
          {visible.map(({ id, name, org }) => (
            <li key={id}>
              <button
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted',
                  selected.includes(id) && 'bg-primary/10 hover:bg-primary/15',
                )}
                onClick={(e) => clickPerson(id, e.metaKey || e.ctrlKey || e.shiftKey)}
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                  {name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 truncate font-medium">
                    {name}
                    {core.has(id) && <Star className="size-3 fill-current text-amber-500" />}
                  </span>
                  {org && <span className="block truncate text-xs text-muted-foreground">{org}</span>}
                </span>
                <PresenceDots who={presence.filter((s) => s.focus === id)} />
              </button>
            </li>
          ))}
        </ul>
        {!showTrash && all.length === 0 && (
          <div className="grid gap-2 p-4 text-sm text-muted-foreground">
            Noch keine Kontakte.
            <Button variant="outline" onClick={() => seedExample(doc, user)}>
              Beispieldaten anlegen
            </Button>
          </div>
        )}
      </ScrollArea>
      <div className="border-t p-2">
        <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => setShowTrash((v) => !v)}>
          <Trash2 /> {showTrash ? 'Zurück zu den Kontakten' : `Papierkorb (${trashCount})`}
        </Button>
      </div>
    </aside>
  )
}
