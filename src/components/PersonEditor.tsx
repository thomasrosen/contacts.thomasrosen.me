import { ArrowLeft, ArrowLeftRight, ArrowRight, Download, ExternalLink, History, MessageSquare, Minus, Plus, Star, Trash2, Undo2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import {
  addEntry,
  addNote,
  addRelation,
  categoryOf,
  dirFor,
  displayName,
  entriesOf,
  firstValue,
  liveConnections,
  notesOf,
  relationsOf,
  removeEntry,
  removeNote,
  setCore,
  setEntry,
  setTags,
  softDeletePerson,
  tagsOf,
  touch,
} from '@/model/ops'
import { FIELDS, getRoots, LIST_FIELDS, NAME_FIELDS, NAME_FIELDS_ALWAYS, type FieldKey, type YEntry, type YPerson } from '@/model/schema'
import { download, exportVCards, fileSafe } from '@/model/vcard'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { HistoryDialog, PhotoDialog } from './PersonDialogs'
import { PersonAvatar } from './PersonAvatar'
import { PersonPicker } from './PersonPicker'
import { YTextarea } from './YTextarea'

const fmt = (t?: unknown) => (typeof t === 'number' ? new Date(t).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–')

/** Inset grouped card, like iOS Settings/Contacts. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mx-3 mb-4">
      {title && <h3 className="mb-1 px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>}
      <div className="divide-y overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 [&>*]:border-border/70">{children}</div>
    </section>
  )
}

export const addRowClass = 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50'
export const AddRowContent = ({ label }: { label: string }) => (
  <>
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-green-500 text-white">
      <Plus className="size-3.5" strokeWidth={3} />
    </span>
    {label}
  </>
)
export function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className={addRowClass} onClick={onClick}>
      <AddRowContent label={label} />
    </button>
  )
}

export function RemoveButton({ onClick, title = 'Entfernen' }: { onClick: () => void; title?: string }) {
  return (
    <button className="mt-1.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600" title={title} onClick={onClick}>
      <Minus className="size-3.5" strokeWidth={3} />
    </button>
  )
}

const SOCIAL_URL: Record<string, (u: string) => string> = {
  instagram: (u) => `https://instagram.com/${u}`,
  threads: (u) => `https://threads.net/@${u}`,
  tiktok: (u) => `https://tiktok.com/@${u}`,
  x: (u) => `https://x.com/${u}`,
  bluesky: (u) => `https://bsky.app/profile/${u}`,
  facebook: (u) => `https://facebook.com/${u}`,
  linkedin: (u) => `https://linkedin.com/in/${u}`,
  youtube: (u) => `https://youtube.com/@${u}`,
  twitch: (u) => `https://twitch.tv/${u}`,
  github: (u) => `https://github.com/${u}`,
  snapchat: (u) => `https://snapchat.com/add/${u}`,
}

function linkFor(field: FieldKey, type: string, value: string): string | null {
  const v = value.trim()
  if (!v) return null
  if (field === 'social') return SOCIAL_URL[type]?.(v.replace(/^@/, '')) ?? null
  if (field === 'url') return /^https?:\/\//.test(v) ? v : `https://${v}`
  if (field === 'email') return `mailto:${v}`
  if (field === 'tel') return `tel:${v.replace(/\s/g, '')}`
  if (field === 'adr') return `https://maps.apple.com/?q=${encodeURIComponent(v)}`
  return null
}

/** One value row: [–] [type] value + optional comment. */
function EntryRow({
  person,
  field,
  entryId,
  entry,
  removable,
  autoFocus,
}: {
  person: YPerson
  field: FieldKey
  entryId?: string
  entry?: YEntry
  removable: boolean
  autoFocus?: boolean
}) {
  const { doc, user } = useApp()
  const def = FIELDS[field]
  const value = (entry?.get('value') as string) ?? ''
  const type = (entry?.get('type') as string) ?? def.types?.[0]?.key ?? ''
  const comment = (entry?.get('comment') as string) ?? ''
  const [commentOpen, setCommentOpen] = useState(false)
  const link = linkFor(field, type, value)

  const set = (key: string, v: string) => {
    if (entryId) setEntry(doc, user, person, entryId, key, v)
    else if (key === 'value' && v) addEntry(doc, user, person, field, { value: v })
  }

  return (
    <div className="group flex items-start gap-2 px-3 py-1.5">
      {removable && entryId && <RemoveButton onClick={() => removeEntry(doc, user, person, entryId)} />}
      {def.types && (
        <select
          className="mt-1 w-24 shrink-0 appearance-none truncate bg-transparent text-sm text-primary outline-none"
          value={type}
          onChange={(e) => set('type', e.target.value)}
          title="Art"
        >
          {def.types.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
      )}
      <div className="min-w-0 flex-1">
        <input
          className="w-full bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground/60"
          type={def.input}
          value={value}
          placeholder={def.placeholder ?? def.label}
          autoFocus={autoFocus}
          onChange={(e) => set('value', e.target.value)}
        />
        {(comment || commentOpen) && entryId && (
          <input
            className="w-full bg-transparent pb-1 text-xs text-muted-foreground italic outline-none placeholder:text-muted-foreground/50"
            value={comment}
            placeholder="Kommentar, z. B. „nicht sicher, ob aktuell“"
            autoFocus={commentOpen && !comment}
            onChange={(e) => setEntry(doc, user, person, entryId, 'comment', e.target.value)}
            onBlur={() => setCommentOpen(false)}
          />
        )}
      </div>
      {link && (
        <a href={link} target="_blank" rel="noreferrer" className="mt-1.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground" title="Öffnen">
          <ExternalLink className="size-3.5" />
        </a>
      )}
      {entryId && (
        <button
          className={cn('mt-1.5 hover:text-foreground', comment ? 'text-primary' : 'text-muted-foreground opacity-0 group-hover:opacity-100')}
          title="Kommentar"
          onClick={() => setCommentOpen(true)}
        >
          <MessageSquare className="size-3.5" />
        </button>
      )}
    </div>
  )
}

function NameGroup({ person, lastAdded, onAdd }: { person: YPerson; lastAdded: string | null; onAdd: (id: string) => void }) {
  const { doc, user } = useApp()
  const rows: ReactNode[] = []
  for (const field of NAME_FIELDS) {
    const entries = entriesOf(person, field)
    const always = NAME_FIELDS_ALWAYS.includes(field)
    if (!entries.length && always) rows.push(<EntryRow key={`${field}-0`} person={person} field={field} removable={false} />)
    entries.forEach(([id, e], i) =>
      rows.push(
        <EntryRow
          key={i === 0 ? `${field}-0` : id}
          person={person}
          field={field}
          entryId={id}
          entry={e}
          removable={!always || i > 0}
          autoFocus={id === lastAdded}
        />,
      ),
    )
  }
  return (
    <Group>
      {rows}
      <DropdownMenu>
        <DropdownMenuTrigger className={addRowClass}>
          <AddRowContent label="Feld hinzufügen" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          {NAME_FIELDS.map((f) => (
            <DropdownMenuItem key={f} onClick={() => onAdd(addEntry(doc, user, person, f))}>
              {FIELDS[f].label}
              {entriesOf(person, f).length > 0 && <span className="ml-auto text-xs text-muted-foreground">weitere</span>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </Group>
  )
}

function ListGroup({ person, field, lastAdded, onAdd }: { person: YPerson; field: FieldKey; lastAdded: string | null; onAdd: (id: string) => void }) {
  const { doc, user } = useApp()
  const def = FIELDS[field]
  const entries = entriesOf(person, field)
  return (
    <Group>
      {entries.map(([id, e]) => (
        <EntryRow key={id} person={person} field={field} entryId={id} entry={e} removable autoFocus={id === lastAdded} />
      ))}
      <AddRow label={`${def.addLabel} hinzufügen`} onClick={() => onAdd(addEntry(doc, user, person, field))} />
    </Group>
  )
}

const DirIcon = ({ d }: { d: 'out' | 'in' | 'both' }) =>
  d === 'both' ? <ArrowLeftRight className="size-3" /> : d === 'out' ? <ArrowRight className="size-3" /> : <ArrowLeft className="size-3" />

function ConnectionsGroup({ id }: { id: string }) {
  const { doc, user, select, clickPerson } = useApp()
  const { persons } = getRoots(doc)
  const mine = liveConnections(doc).filter(([, c]) => c.get('a') === id || c.get('b') === id)
  return (
    <Group title={`Verbindungen (${mine.length})`}>
      {mine.map(([cid, c]) => {
        const other = (c.get('a') === id ? c.get('b') : c.get('a')) as string
        const op = persons.get(other)
        return (
          <div key={cid} className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50">
            <button onClick={() => clickPerson(other, false)} title="Person öffnen">
              <PersonAvatar person={op} size={36} />
            </button>
            <button className="min-w-0 flex-1 text-left" onClick={() => select({ kind: 'connection', id: cid })}>
              <span className="block truncate text-sm font-medium">{displayName(op)}</span>
              <span className="mt-0.5 flex flex-wrap gap-1">
                {relationsOf(c, false, doc).map(([rid, r]) => {
                  const cat = categoryOf(doc, r.get('category') as string)
                  return (
                    <span key={rid} className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      <Dot color={cat.color} className="size-2" />
                      {cat.label}
                      <DirIcon d={dirFor(c, r, id)} />
                    </span>
                  )
                })}
              </span>
            </button>
          </div>
        )
      })}
      <PersonPicker
        label="Verbindung hinzufügen"
        exclude={[id]}
        onPick={(other) => {
          addRelation(doc, user, id, other, 'knows', 'both')
          const c = liveConnections(doc).find(([, c]) => [c.get('a'), c.get('b')].includes(other) && [c.get('a'), c.get('b')].includes(id))
          if (c) select({ kind: 'connection', id: c[0] })
        }}
      />
    </Group>
  )
}

function ActionButton({ icon, label, onClick, active }: { icon: ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button className="flex w-16 flex-col items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={onClick}>
      <span className={cn('flex size-10 items-center justify-center rounded-full bg-background shadow-xs ring-1 ring-black/5', active && 'text-amber-500')}>{icon}</span>
      {label}
    </button>
  )
}

export function PersonEditor({ id }: { id: string }) {
  const { doc, user, select, clickPerson } = useApp()
  const { persons, core } = getRoots(doc)
  const p = persons.get(id)
  const [lastAdded, setLastAdded] = useState<string | null>(null)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  if (!p) return <p className="p-4 text-sm text-muted-foreground">Person nicht gefunden.</p>
  const deleted = !!p.get('deletedAt')
  const mergedInto = p.get('mergedInto') as string | undefined
  const name = displayName(p)
  const sub = [firstValue(p, 'title'), firstValue(p, 'org')].filter(Boolean).join(' · ')

  return (
    <div className="pb-6">
      <div className="flex flex-col items-center gap-1 px-4 pt-6 pb-4 text-center">
        <button onClick={() => setPhotoOpen(true)} title="Foto bearbeiten">
          <PersonAvatar person={p} size={96} className="shadow-sm" />
        </button>
        <button className="text-xs font-medium text-primary" onClick={() => setPhotoOpen(true)}>
          Foto bearbeiten
        </button>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">{name}</h2>
        {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
        <div className="mt-3 flex gap-2">
          <ActionButton icon={<Download className="size-4" />} label="vCard" onClick={() => download(`${fileSafe(name)}.vcf`, exportVCards(doc, [id]), 'text/vcard')} />
          <ActionButton icon={<History className="size-4" />} label="Verlauf" onClick={() => setHistoryOpen(true)} />
          <ActionButton
            icon={<Star className={cn('size-4', core.has(id) && 'fill-current')} />}
            label="Kern"
            active={core.has(id)}
            onClick={() => setCore(doc, id, !core.has(id))}
          />
          {deleted ? (
            <ActionButton icon={<Undo2 className="size-4" />} label="Zurück" onClick={() => softDeletePerson(doc, user, id, false)} />
          ) : (
            <ActionButton
              icon={<Trash2 className="size-4" />}
              label="Löschen"
              onClick={() => {
                softDeletePerson(doc, user, id)
                select({ kind: 'none' })
              }}
            />
          )}
        </div>
      </div>

      {deleted && (
        <p className="mx-3 mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
          {mergedInto ? (
            <>
              Zusammengeführt in{' '}
              <button className="font-medium underline" onClick={() => clickPerson(mergedInto, false)}>
                {displayName(persons.get(mergedInto))}
              </button>
              .
            </>
          ) : (
            <>Im Papierkorb (von {String(p.get('deletedBy') ?? '?')}).</>
          )}
        </p>
      )}

      <NameGroup person={p} lastAdded={lastAdded} onAdd={setLastAdded} />
      {LIST_FIELDS.map((f) => (
        <ListGroup key={f} person={p} field={f} lastAdded={lastAdded} onAdd={setLastAdded} />
      ))}

      <Group title="Notizen">
        {notesOf(p).map(([nid, n], _i, all) => (
          <div key={nid} className="flex items-start gap-2 px-3 py-1">
            {all.length > 1 && <RemoveButton onClick={() => removeNote(doc, user, p, nid)} />}
            <YTextarea
              ytext={n.get('text') as Y.Text}
              rows={3}
              onLocalEdit={() => touch(doc, user, p)}
              placeholder="Woher kennen wir die Person? …"
              className="min-h-16 resize-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            />
          </div>
        ))}
        <AddRow label="Notiz hinzufügen" onClick={() => addNote(doc, user, p)} />
      </Group>

      <Group title="Schlagwörter">
        <input
          className="w-full bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground/60"
          value={tagsOf(p).join(', ')}
          placeholder="mit Komma getrennt, z. B. Uni, Sportverein"
          onChange={(e) => setTags(doc, user, p, e.target.value.split(','))}
        />
      </Group>

      <ConnectionsGroup id={id} />

      <p className="px-6 text-center text-xs text-muted-foreground">
        Angelegt {fmt(p.get('createdAt'))} von {String(p.get('createdBy') ?? '?')}
        <br />
        Geändert {fmt(p.get('updatedAt'))} von {String(p.get('updatedBy') ?? '?')}
      </p>

      <PhotoDialog person={p} open={photoOpen} onOpenChange={setPhotoOpen} />
      <HistoryDialog personId={id} open={historyOpen} onOpenChange={setHistoryOpen} />
    </div>
  )
}
