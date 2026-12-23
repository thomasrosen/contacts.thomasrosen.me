import { Check, ChevronsUpDown, ExternalLink, FileUp, Loader2, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { enqueuePlaces } from '@/model/placeQueue'
import { categoryFor, importPlaces, knownPlaces, labelFor, readSavedPlaces, type ListTarget, type SavedList } from '@/model/placesImport'
import { getThing, resolveWho } from '@/model/ops'
import { labelKey, orgCategories, passingLabels } from '@/model/places'
import { cn } from '@/lib/utils'
import { Group } from './Grouped'
import { EmojiTile } from './PlaceParts'
import { useSyncStatus } from './Settings'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

const count = (n: number, one = 'Ort', many = 'Orte') => `${n.toLocaleString('de')} ${n === 1 ? one : many}`

/** The saved places from Google Maps: pick the export, choose for every list what its places are, done. */
export function PlacesImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const { doc, user, provider } = useApp()
  const { online, synced } = useSyncStatus()
  const hasCard = !!getThing(doc, resolveWho(doc, user))
  const fileRef = useRef<HTMLInputElement>(null)
  const [lists, setLists] = useState<SavedList[] | null>(null)
  const [targets, setTargets] = useState<ListTarget[]>([])
  const [notes, setNotes] = useState(true)
  const [state, setState] = useState<'' | 'reading' | 'importing' | 'empty' | 'broken' | 'cut'>('')

  const read = async (files: File[]) => {
    if (!files.length) return
    setState('reading')
    try {
      const found = await readSavedPlaces(files)
      if (!found.length) return setState('empty')
      setTargets(
        found.map((l) => {
          const label = hasCard && labelFor(doc, l.name)
          if (label) return { to: 'person', label: label.label }
          const c = categoryFor(doc, l.name)
          return c ? { to: 'category', id: c.id } : { to: 'skip' }
        }),
      )
      setLists(found)
      setState('')
    } catch {
      setState('broken')
    }
  }

  const { fresh, known } = useMemo(() => {
    const there = knownPlaces(doc)
    const keys = new Set((lists ?? []).flatMap((l, i) => (targets[i].to === 'skip' ? [] : l.rows.map((r) => r.key))))
    const known = [...keys].filter((k) => there.has(k)).length
    return { fresh: keys.size - known, known }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, lists, targets, state])

  /** Until the socket has passed everything on, so it does not pile up on this device. */
  const sent = async () => {
    for (let waited = 0; waited < 15_000; waited += 50) {
      await new Promise((r) => setTimeout(r, 50))
      if (!provider.wsconnected) return false
      if (!provider.ws?.bufferedAmount) return true
    }
    return false
  }
  const run = async () => {
    setState('importing')
    const { created, updated, queue, complete } = await importPlaces(doc, user, lists!.map((list, i) => ({ list, target: targets[i] })), notes, sent)
    enqueuePlaces(queue)
    if (!complete) return setState('cut')
    onDone([created && count(created) + ' importiert', updated && count(updated) + ' ergänzt'].filter(Boolean).join(', ') || 'Alles war schon da')
    onClose()
  }
  const busy = state === 'reading' || state === 'importing'

  return (
    <SheetDialog label="Orte aus Google Maps" onOpenChange={(o) => !o && !busy && onClose()}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Schließen" onClick={onClose} disabled={busy}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Orte aus Google Maps"
          subtitle={lists && [`${fresh.toLocaleString('de')} neu`, known > 0 && `${known.toLocaleString('de')} schon da`].filter(Boolean).join(' · ')}
          right={
            lists && (
              <RoundButton green title="Importieren" onClick={() => void run()} disabled={busy || !online || !synced || !(fresh + known)}>
                {busy ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" strokeWidth={3} />}
              </RoundButton>
            )
          }
        />
        <div className="min-h-0 flex-1 overflow-y-auto pt-1 pb-6">
          {!lists ? (
            <>
              <Group>
                <a className="flex items-center gap-3 px-3 py-3 text-sm hover:bg-muted/50" href="https://takeout.google.com/" target="_blank" rel="noreferrer">
                  <Step n={1} />
                  <span className="flex-1">
                    Google Takeout öffnen
                    <span className="block text-xs text-muted-foreground">Auswahl aufheben, nur „Gespeichert“ anhaken, exportieren</span>
                  </span>
                  <ExternalLink className="size-4 text-muted-foreground" />
                </a>
                <button className="flex w-full items-center gap-3 px-3 py-3 text-left text-sm hover:bg-muted/50" onClick={() => fileRef.current?.click()} disabled={busy}>
                  <Step n={2} />
                  <span className="flex-1">
                    Datei auswählen
                    <span className="block text-xs text-muted-foreground">ZIP von Google oder einzelne CSV-Dateien</span>
                  </span>
                  {busy ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <FileUp className="size-4 text-muted-foreground" />}
                </button>
              </Group>
              {(state === 'empty' || state === 'broken') && (
                <p className="px-6 text-sm text-destructive">{state === 'empty' ? 'In der Datei sind keine Orte aus Google Maps.' : 'Die Datei ließ sich nicht lesen.'}</p>
              )}
            </>
          ) : (
            <>
              {!busy && (state === 'cut' || !online) && (
                <p className="px-6 pb-3 text-sm text-destructive">{state === 'cut' ? 'Die Verbindung ist abgebrochen. Nochmal importieren ergänzt den Rest.' : 'Der Import geht nur online.'}</p>
              )}
              <Group title="Listen">
                {lists.map((l, i) => (
                  <ListRow key={i} canLink={hasCard} list={l} target={targets[i]} onChange={(t) => setTargets((all) => all.map((x, j) => (j === i ? t : x)))} />
                ))}
              </Group>
              <Group>
                <label className="flex items-center justify-between gap-3 px-3 py-3 text-sm">
                  Notizen übernehmen
                  <Switch checked={notes} onCheckedChange={setNotes} />
                </label>
              </Group>
              <p className="px-6 text-xs text-muted-foreground">Google exportiert keine genauen Standorte. Sie werden nach dem Import gesucht; was sich nicht findet, bleibt als „ungefähr“ markiert.</p>
            </>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,.csv,application/zip,text/csv"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            void read(files)
          }}
        />
      </div>
    </SheetDialog>
  )
}

const Step = ({ n }: { n: number }) => <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">{n}</span>

function ListRow({ list, target, canLink, onChange }: { list: SavedList; target: ListTarget; /** whoever imports has a card of their own */ canLink: boolean; onChange: (t: ListTarget) => void }) {
  const { doc } = useApp()
  const all = orgCategories(doc).filter((c) => c.label)
  const chosen = target.to === 'category' ? all.find((c) => c.id === target.id) : undefined
  const labels = passingLabels(doc)
  const personal = target.to === 'person' ? labels.find((l) => l.label === target.label) : undefined
  const skip = target.to === 'skip'
  const label = chosen?.label ?? { skip: 'Nicht importieren', none: 'Ohne Kategorie', new: 'Neue Kategorie', category: '', person: target.to === 'person' ? `Bei dir: ${target.label}` : '' }[target.to]
  const mark = (on: boolean) => <span className="flex w-5 justify-center">{on && <Check />}</span>
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50">
        <EmojiTile emoji={(chosen ?? personal)?.emoji ?? ''} className={cn(skip && 'opacity-40')} />
        <span className={cn('min-w-0 flex-1', skip && 'text-muted-foreground')}>
          <span className="block truncate font-medium">{list.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {count(list.rows.length)} · <span className={cn(!skip && 'text-[#0a84ff]')}>{label}</span>
          </span>
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onClick={() => onChange({ to: 'skip' })}>{mark(skip)} Nicht importieren</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange({ to: 'none' })}>{mark(target.to === 'none')} Ohne Kategorie</DropdownMenuItem>
        {!all.some((c) => labelKey(c.label) === labelKey(list.name)) && (
          <DropdownMenuItem onClick={() => onChange({ to: 'new' })}>
            {mark(target.to === 'new')}
            <span className="min-w-0 truncate">Neue Kategorie „{list.name}“</span>
          </DropdownMenuItem>
        )}
        {canLink && labels.length > 0 && <DropdownMenuSeparator />}
        {canLink &&
          labels.map((l) => (
            <DropdownMenuItem key={l.key} onClick={() => onChange({ to: 'person', label: l.label })}>
              <span className="w-5 text-center text-base leading-none">{l.emoji}</span>
              <span className="min-w-0 flex-1 truncate">Bei dir: {l.label}</span>
              {personal === l && <Check />}
            </DropdownMenuItem>
          ))}
        <DropdownMenuSeparator />
        {all.map((c) => (
          <DropdownMenuItem key={c.id} onClick={() => onChange({ to: 'category', id: c.id })}>
            <span className="w-5 text-center text-base leading-none">{c.emoji}</span>
            <span className="min-w-0 flex-1 truncate">{c.label}</span>
            {chosen?.id === c.id && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
