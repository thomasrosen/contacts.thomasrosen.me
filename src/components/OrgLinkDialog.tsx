import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { thingRank } from '@/model/fuzzy'
import { addLink, connectAll, LINK_DETAIL_KEYS, detailVal, displayName, findOrCreateOrg, getThing, linksBetween, fittingCategories, liveThings, val } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { KIND } from '@/model/schema'
import { CategoryPicker } from './Categories'
import { appleGreen } from './Grouped'
import { ThingAvatar } from './ThingAvatar'

/**
 * Link a person to an organisation: pick an existing one or create it by name, and choose how
 * they are related ("arbeitet bei", "Mitglied von" …) – that replaces vCard's company/position.
 */
/** description: replaces the question under the title (e.g. for several people at once) */
export function OrgLinkDialog({ personId, open, onOpenChange, description }: { personId: string; open: boolean; onOpenChange: (o: boolean) => void; description?: string }) {
  const { doc, user, select } = useApp()
  const [q, setQ] = useState('')
  const [category, setCategory] = useState(() => fittingCategories(doc, 'person', 'org')[0]?.id ?? 'works-at')
  const person = getThing(doc, personId)
  const orgs = liveThings(doc, KIND.org)
    .flatMap(([id, t]) => {
      const rank = thingRank(t, q)
      return rank === null ? [] : [{ id, t, rank, name: displayName(t), linked: linksBetween(doc, personId, id).length > 0 }]
    })
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'de'))
  const exact = orgs.some((o) => o.name.toLowerCase() === q.trim().toLowerCase())
  const pick = (orgId: string) => {
    // an existing link with role or dates is an experience entry of its own: a second one means another role there
    const same = linksBetween(doc, personId, orgId).find((l) => l.category === category)
    if (same && LINK_DETAIL_KEYS.some((k) => k !== 'note' && detailVal(same.t, k))) addLink(doc, user, personId, orgId, category, 'ab')
    else connectAll(doc, user, [personId, orgId], category, 'ab')
    setQ('')
    onOpenChange(false)
    // straight to the connection, to fill in role and dates
    select({ kind: 'pair', a: personId, b: orgId })
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Organisation hinzufügen</DialogTitle>
          <DialogDescription>{description ?? `Wo ist oder war ${val(person, 'givenName') || displayName(person)} dabei? Rolle und Zeitraum trägst du danach ein.`}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 text-sm">
          <span className="shrink-0 text-muted-foreground">{val(person, 'givenName') || displayName(person)}</span>
          <CategoryPicker className="min-w-0 flex-1" ends={['person', 'org']} value={category} onChange={setCategory} />
        </div>
        <Input autoFocus placeholder="Organisation suchen oder neu anlegen…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="-mx-2 max-h-64 overflow-y-auto">
          {q.trim() && !exact && (
            <button className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => pick(findOrCreateOrg(doc, user, q))}>
              <span className={`flex size-7 items-center justify-center rounded-[22%] ${appleGreen}`}>
                <Plus className="size-4" />
              </span>
              „{q.trim()}“ neu anlegen
            </button>
          )}
          {orgs.map((o) => (
            <button key={o.id} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => pick(o.id)}>
              <ThingAvatar thing={o.t} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block break-words">{o.name}</span>
                <span className="block text-xs text-muted-foreground">{orgSubInfo(doc, o.id, o.t)}</span>
              </span>
              {o.linked && <span className="text-xs text-muted-foreground">verbunden</span>}
            </button>
          ))}
          {!orgs.length && !q.trim() && <p className="px-2 py-1.5 text-sm text-muted-foreground">Noch keine Organisationen – Namen eintippen, um eine anzulegen.</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
