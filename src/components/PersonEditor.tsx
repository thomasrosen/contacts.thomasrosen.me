import { Star, Trash2, Plus, X } from 'lucide-react'
import type * as Y from 'yjs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { useApp } from '@/context'
import {
  addMultiEntry,
  displayName,
  getMulti,
  liveConnections,
  setCategories,
  setCore,
  setPersonField,
  softDeletePerson,
  touch,
} from '@/model/ops'
import { getRoots, MULTI_FIELDS, NAME_PARTS, RELATED_BY_KEY, SIMPLE_FIELDS, TYPE_LABELS, type MultiFieldKey } from '@/model/schema'
import { Field, nativeSelect } from './Field'
import { YTextarea } from './YTextarea'

const fmt = (t?: unknown) => (typeof t === 'number' ? new Date(t).toLocaleString('de-DE') : '–')

export function PersonEditor({ id }: { id: string }) {
  const { doc, user, select, clickPerson } = useApp()
  const { persons, core } = getRoots(doc)
  const p = persons.get(id)
  if (!p) return <p className="p-4 text-sm text-muted-foreground">Person nicht gefunden.</p>
  const str = (k: string) => (p.get(k) as string | undefined) ?? ''
  const set = (k: string) => (v: string) => setPersonField(doc, user, id, k, v)
  const deleted = !!p.get('deletedAt')
  const note = p.get('note') as Y.Text
  const cats = [...((p.get('categories') as Y.Map<boolean> | undefined)?.keys() ?? [])]
  const myConnections = liveConnections(doc).filter(([, c]) => c.get('a') === id || c.get('b') === id)

  return (
    <div className="grid gap-4 p-4">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <Input
            className="h-10 text-lg font-semibold"
            value={str('fn')}
            placeholder={displayName(p)}
            onChange={(e) => set('fn')(e.target.value)}
            aria-label="Anzeigename (FN)"
          />
          <p className="mt-1 text-xs text-muted-foreground">Anzeigename (vCard FN)</p>
        </div>
        {deleted ? (
          <Button variant="outline" onClick={() => softDeletePerson(doc, user, id, false)}>
            Wiederherstellen
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            title="In den Papierkorb"
            onClick={() => {
              softDeletePerson(doc, user, id)
              select({ kind: 'none' })
            }}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      {deleted && (
        <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
          Im Papierkorb (gelöscht von {str('deletedBy') || '?'}). Bearbeiten ist trotzdem möglich.
        </p>
      )}

      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={core.has(id)} onCheckedChange={(v) => setCore(doc, id, !!v)} />
        <Star className="size-4" /> Kernmitglied (wird in die Mitte gezogen)
      </label>

      <div className="grid grid-cols-2 gap-2">
        {NAME_PARTS.map((f) => (
          <Field key={f.key} label={f.label} value={str(f.key)} onChange={set(f.key)} />
        ))}
        {SIMPLE_FIELDS.map((f) => (
          <Field key={f.key} label={f.label} type={f.type} value={str(f.key)} onChange={set(f.key)} />
        ))}
      </div>

      {(Object.keys(MULTI_FIELDS) as MultiFieldKey[]).map((key) => (
        <MultiField key={key} person={p} field={key} />
      ))}

      <Field
        label="Kategorien (vCard CATEGORIES, mit Komma getrennt)"
        value={cats.join(', ')}
        onChange={(v) => setCategories(doc, user, p, v.split(','))}
      />

      <div className="grid gap-1">
        <Label className="text-xs text-muted-foreground">Notiz (vCard NOTE) – wird zeichenweise zusammengeführt</Label>
        <YTextarea ytext={note} rows={5} onLocalEdit={() => touch(doc, user, p)} placeholder="Woher kennen wir die Person? …" />
      </div>

      <Separator />
      <div className="grid gap-2">
        <h3 className="text-sm font-semibold">Verbindungen ({myConnections.length})</h3>
        {myConnections.length === 0 && (
          <p className="text-xs text-muted-foreground">Mehrere Personen mit ⌘/Shift-Klick auswählen, um sie zu verbinden.</p>
        )}
        {myConnections.map(([cid, c]) => {
          const other = (c.get('a') === id ? c.get('b') : c.get('a')) as string
          const types = [...((c.get('types') as Y.Map<boolean>)?.keys() ?? [])]
          return (
            <div key={cid} className="flex items-center gap-2 rounded-md border p-2 text-sm">
              <button className="font-medium hover:underline" onClick={() => clickPerson(other, false)}>
                {displayName(persons.get(other))}
              </button>
              <div className="flex flex-1 flex-wrap gap-1">
                {types.map((t) => (
                  <Badge key={t} variant="secondary" style={{ color: RELATED_BY_KEY[t]?.color }}>
                    {RELATED_BY_KEY[t]?.label ?? t}
                  </Badge>
                ))}
              </div>
              <Button variant="ghost" size="xs" onClick={() => select({ kind: 'connection', id: cid })}>
                Bearbeiten
              </Button>
            </div>
          )
        })}
      </div>

      <Separator />
      <p className="text-xs text-muted-foreground">
        Angelegt {fmt(p.get('createdAt'))} von {str('createdBy') || '?'} · Zuletzt geändert {fmt(p.get('updatedAt'))} von{' '}
        {str('updatedBy') || '?'}
      </p>
    </div>
  )
}

function MultiField({ person, field }: { person: Y.Map<unknown>; field: MultiFieldKey }) {
  const { doc, user } = useApp()
  const def = MULTI_FIELDS[field]
  const list = getMulti(person, field)
  const entries = list ? [...list.entries()].sort(([, a], [, b]) => (a.get('order') as number) - (b.get('order') as number)) : []
  const update = (e: Y.Map<unknown>, k: string, v: string) =>
    doc.transact(() => {
      e.set(k, v)
      touch(doc, user, person)
    })

  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between">
        <Label className="text-xs text-muted-foreground">
          {def.label} (vCard {def.vcard})
        </Label>
        <Button variant="ghost" size="xs" onClick={() => addMultiEntry(doc, user, person, field, def.types[0])}>
          <Plus /> hinzufügen
        </Button>
      </div>
      {entries.map(([eid, e]) => (
        <div key={eid} className="flex gap-2">
          <select className={nativeSelect} value={e.get('type') as string} onChange={(ev) => update(e, 'type', ev.target.value)}>
            {def.types.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t] ?? t}
              </option>
            ))}
          </select>
          <Input
            type={def.inputType}
            value={(e.get('value') as string) ?? ''}
            onChange={(ev) => update(e, 'value', ev.target.value)}
          />
          <Button
            variant="ghost"
            size="icon"
            title="Entfernen"
            onClick={() =>
              doc.transact(() => {
                list.delete(eid)
                touch(doc, user, person)
              })
            }
          >
            <X />
          </Button>
        </div>
      ))}
    </div>
  )
}
