import { Trash2 } from 'lucide-react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useApp } from '@/context'
import { displayName, softDeleteConnection, touch } from '@/model/ops'
import { getRoots, RELATED_TYPES } from '@/model/schema'
import { YTextarea } from './YTextarea'

export function ConnectionEditor({ id }: { id: string }) {
  const { doc, user, select, clickPerson } = useApp()
  const { persons, connections } = getRoots(doc)
  const c = connections.get(id)
  if (!c || c.get('deletedAt')) return <p className="p-4 text-sm text-muted-foreground">Verbindung gelöscht.</p>
  const a = c.get('a') as string
  const b = c.get('b') as string
  const types = c.get('types') as Y.Map<boolean>

  return (
    <div className="grid gap-4 p-4">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-lg font-semibold">
          <button className="hover:underline" onClick={() => clickPerson(a, false)}>
            {displayName(persons.get(a))}
          </button>{' '}
          ↔{' '}
          <button className="hover:underline" onClick={() => clickPerson(b, false)}>
            {displayName(persons.get(b))}
          </button>
        </h2>
        <Button
          variant="ghost"
          size="icon"
          title="Verbindung löschen"
          onClick={() => {
            softDeleteConnection(doc, user, id)
            select({ kind: 'none' })
          }}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="grid gap-2">
        <Label className="text-xs text-muted-foreground">Art der Verbindung (vCard RELATED;TYPE=…)</Label>
        <div className="grid grid-cols-2 gap-2">
          {RELATED_TYPES.map((t) => (
            <label key={t.key} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={types.has(t.key)}
                onCheckedChange={(v) =>
                  doc.transact(() => {
                    if (v) types.set(t.key, true)
                    else types.delete(t.key)
                    touch(doc, user, c)
                  })
                }
              />
              <span className="size-2 rounded-full" style={{ background: t.color }} />
              {t.label}
            </label>
          ))}
        </div>
      </div>
      <div className="grid gap-1">
        <Label className="text-xs text-muted-foreground">Woher kennen sich die beiden?</Label>
        <YTextarea ytext={c.get('note') as Y.Text} rows={4} onLocalEdit={() => touch(doc, user, c)} />
      </div>
    </div>
  )
}
