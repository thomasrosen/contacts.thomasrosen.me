import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/context'
import { connectAll, displayName } from '@/model/ops'
import { getRoots, RELATED_TYPES } from '@/model/schema'

export function ConnectPanel({ ids }: { ids: string[] }) {
  const { doc, user, select, clickPerson } = useApp()
  const { persons } = getRoots(doc)
  const [types, setTypes] = useState<string[]>(['friend'])
  const pairs = (ids.length * (ids.length - 1)) / 2

  return (
    <div className="grid gap-4 p-4">
      <h2 className="text-lg font-semibold">{ids.length} Personen ausgewählt</h2>
      <div className="flex flex-wrap gap-1">
        {ids.map((id) => (
          <Button key={id} variant="outline" size="sm" onClick={() => clickPerson(id, false)}>
            {displayName(persons.get(id))}
          </Button>
        ))}
      </div>
      <div className="grid gap-2">
        <p className="text-sm">Wie kennen sich diese Personen?</p>
        <div className="grid grid-cols-2 gap-2">
          {RELATED_TYPES.map((t) => (
            <label key={t.key} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={types.includes(t.key)}
                onCheckedChange={(v) => setTypes((cur) => (v ? [...cur, t.key] : cur.filter((x) => x !== t.key)))}
              />
              <span className="size-2 rounded-full" style={{ background: t.color }} />
              {t.label}
            </label>
          ))}
        </div>
      </div>
      <Button
        disabled={!types.length}
        onClick={() => {
          connectAll(doc, user, ids, types)
          select({ kind: 'none' })
        }}
      >
        {pairs === 1 ? 'Verbinden' : `Alle miteinander verbinden (${pairs} Verbindungen)`}
      </Button>
      <p className="text-xs text-muted-foreground">Bestehende Verbindungen bekommen die gewählten Arten zusätzlich.</p>
    </div>
  )
}
