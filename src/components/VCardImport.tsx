import { Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { displayName, getThing } from '@/model/ops'
import {
  changeKey,
  connsFor,
  decisionsFor,
  fieldChanges,
  isSure,
  photoReplaces,
  planFor,
  runImport,
  type Candidate,
  type Conn,
  type Decisions,
  type ImportCard,
  type ImportRequest,
  type Plan,
} from '@/model/vcardImport'
import { cn } from '@/lib/utils'
import { CategoryPicker } from './Categories'

/*
 * "vCard importieren": pick a .vcf file, everything certain is taken over as normal changes, and
 * a dialog asks only about what is not (which contact, connections, names or photos that would
 * replace others) – each with the best match preselected.
 */

const pct = (c: Candidate) => `${Math.round(c.score * 100)} %`
const selectClass = 'h-8 w-full min-w-0 rounded-md bg-muted/60 px-2 text-sm outline-none'

export function VCardImportDialog({ request, onClose, onDone }: { request: ImportRequest; onClose: () => void; onDone: (message: string) => void }) {
  const { doc, user } = useApp()
  const [plans, setPlans] = useState(request.plans)
  const [decisions, setDecisions] = useState(() => request.plans.map((p) => decisionsFor(doc, p)))
  const [busy, setBusy] = useState(false)
  const contactMode = !!request.fixedTarget

  const update = (i: number, p: Plan) => setPlans((ps) => ps.map((x, j) => (j === i ? p : x)))
  const setDecision = (i: number, d: Decisions) => setDecisions((ds) => ds.map((x, j) => (j === i ? d : x)))

  // whole files: the sure ones are only counted, the others shown
  const shown = plans.map((p, i) => ({ p, i })).filter(({ p }) => contactMode || !isSure(doc, p))
  const sureCount = plans.length - shown.length

  const accept = async () => {
    setBusy(true)
    onDone(await runImport(doc, user, plans, decisions))
    onClose()
  }

  const target = request.fixedTarget ? getThing(doc, request.fixedTarget) : undefined
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>vCard importieren</DialogTitle>
          <DialogDescription>
            {contactMode
              ? `Was sicher ist, wird ${displayName(target)} hinzugefügt. Bei den Verbindungen ist der beste Treffer schon ausgewählt.`
              : `${plans.length} ${plans.length === 1 ? 'Kontakt' : 'Kontakte'} in der Datei. Bei allem Unsicheren ist der beste Treffer schon ausgewählt.`}
          </DialogDescription>
        </DialogHeader>
        {!contactMode && sureCount > 0 && (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
            {sureCount} {sureCount === 1 ? 'Kontakt wird' : 'Kontakte werden'} ohne Rückfrage übernommen (eindeutig zugeordnet, keine Verbindungen).
          </p>
        )}
        <div className="grid gap-5">
          {shown.map(({ p, i }) => (
            <PlanSection
              key={i}
              plan={p}
              cards={contactMode ? request.cards : undefined}
              decisions={decisions[i]}
              onPlan={(np) => {
                update(i, np)
                setDecision(i, decisionsFor(doc, np))
              }}
              onDecisions={(d) => setDecision(i, d)}
              showTitle={!contactMode || request.cards.length > 1 || shown.length > 1}
            />
          ))}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Abbrechen
          </Button>
          <Button onClick={accept} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Übernehmen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PlanSection({
  plan,
  cards,
  decisions,
  onPlan,
  onDecisions,
  showTitle,
}: {
  plan: Plan
  cards?: ImportCard[]
  decisions: Decisions
  onPlan: (p: Plan) => void
  onDecisions: (d: Decisions) => void
  showTitle: boolean
}) {
  const { doc } = useApp()
  const changes = fieldChanges(doc, plan)
  const sure = changes.filter((f) => f.sure)
  const ask = changes.filter((f) => !f.sure)
  const replacesPhoto = photoReplaces(doc, plan)
  const photoUrl = useMemo(() => (plan.card.card.photo ? URL.createObjectURL(new Blob([plan.card.card.photo.data as BlobPart], { type: plan.card.card.photo.mime })) : ''), [plan.card])
  useEffect(() => () => void (photoUrl && URL.revokeObjectURL(photoUrl)), [photoUrl])
  const skipped = plan.target === 'skip'

  const setTarget = (target: string) => onPlan({ ...plan, target, conns: connsFor(doc, plan.card, target) })
  const setConn = (c: Conn) => onPlan({ ...plan, conns: plan.conns.map((x) => (x.key === c.key ? c : x)) })

  return (
    <section className="grid gap-3 rounded-xl border p-3">
      {showTitle && (
        <div className="flex items-center gap-3">
          {photoUrl ? <img src={photoUrl} alt="" className="size-10 shrink-0 rounded-full object-cover" /> : <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium">{plan.card.name.slice(0, 1)}</span>}
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{plan.card.name}</p>
            <p className="truncate text-xs text-muted-foreground">{plan.card.card.kind === 'org' ? 'Organisation' : [plan.card.card.title, plan.card.card.org].filter(Boolean).join(' bei ') || 'aus der vCard'}</p>
          </div>
        </div>
      )}

      {cards && cards.length > 1 && (
        <Choice label="Karte aus der Datei">
          <select
            className={selectClass}
            value={cards.indexOf(plan.card)}
            onChange={(e) => onPlan(planFor(doc, cards[Number(e.target.value)], plan.target))}
          >
            {cards.map((c, i) => (
              <option key={i} value={i}>
                {c.name}
              </option>
            ))}
          </select>
        </Choice>
      )}

      {!cards && (
        <Choice label="Kontakt" hint={plan.targetSure ? undefined : 'unsicher'}>
          <select className={selectClass} value={plan.target} onChange={(e) => setTarget(e.target.value)}>
            {plan.candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.sub ? ` – ${c.sub}` : ''} ({c.why}, {pct(c)})
              </option>
            ))}
            <option value="new">Neu anlegen: {plan.card.name}</option>
            <option value="skip">Nicht importieren</option>
          </select>
        </Choice>
      )}

      {!skipped && (
        <>
          {(sure.length > 0 || (plan.card.card.photo && !replacesPhoto)) && (
            <div className="grid gap-1">
              <p className="text-xs font-medium text-muted-foreground">Wird übernommen</p>
              <ul className="grid gap-0.5 text-sm">
                {sure.map((f) => (
                  <li key={changeKey(f)} className="flex gap-2">
                    <span className="w-36 shrink-0 truncate text-muted-foreground">{f.title}</span>
                    <span className="min-w-0 flex-1 truncate" title={f.value}>
                      {f.value.split('\n')[0]}
                    </span>
                  </li>
                ))}
                {plan.card.card.photo && !replacesPhoto && (
                  <li className="flex items-center gap-2">
                    <span className="w-36 shrink-0 text-muted-foreground">Foto</span>
                    <img src={photoUrl} alt="" className="size-6 rounded-full object-cover" />
                  </li>
                )}
              </ul>
            </div>
          )}
          {!sure.length && !plan.card.card.photo && !ask.length && !plan.conns.length && <p className="text-sm text-muted-foreground">Alles aus dieser vCard ist schon da.</p>}

          {(ask.length > 0 || replacesPhoto) && (
            <div className="grid gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">Ersetzen?</p>
              {ask.map((f) => (
                <label key={changeKey(f)} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={decisions.fields.has(changeKey(f))}
                    onCheckedChange={(on) => {
                      const s = new Set(decisions.fields)
                      if (on) s.add(changeKey(f))
                      else s.delete(changeKey(f))
                      onDecisions({ ...decisions, fields: s })
                    }}
                  />
                  <span>
                    {f.title}: „{f.value}“ <span className="text-muted-foreground">statt „{f.replaces}“</span>
                  </span>
                </label>
              ))}
              {replacesPhoto && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={decisions.photo} onCheckedChange={(on) => onDecisions({ ...decisions, photo: !!on })} />
                  <img src={photoUrl} alt="" className="size-6 rounded-full object-cover" />
                  <span>
                    Foto aus der vCard <span className="text-muted-foreground">(das bisherige bleibt in der Fotoliste)</span>
                  </span>
                </label>
              )}
            </div>
          )}

          {plan.conns.length > 0 && (
            <div className="grid gap-2">
              <p className="text-xs font-medium text-muted-foreground">Verbindungen</p>
              {plan.conns.map((c) => (
                <ConnRow key={c.key} conn={c} onChange={setConn} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Choice({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <p className="text-xs font-medium text-muted-foreground">
        {label}
        {hint && <span className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-400">{hint}</span>}
      </p>
      {children}
    </div>
  )
}

function ConnRow({ conn: c, onChange }: { conn: Conn; onChange: (c: Conn) => void }) {
  const skipped = c.choice === 'skip'
  return (
    <div className="grid gap-1.5 rounded-lg bg-muted/40 p-2">
      <p className="text-sm">
        <span className="text-muted-foreground">{c.detail}:</span> {c.name}
      </p>
      <select className={selectClass} value={c.choice} onChange={(e) => onChange({ ...c, choice: e.target.value })}>
        {c.candidates.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
            {x.sub ? ` – ${x.sub}` : ''} ({x.why}, {pct(x)})
          </option>
        ))}
        <option value="new">
          „{c.name}“ neu anlegen ({c.kind === 'org' ? 'Organisation' : 'Person'})
        </option>
        <option value="skip">Nicht verbinden</option>
      </select>
      <div className={cn('flex items-center gap-2', skipped && 'pointer-events-none opacity-40')}>
        <CategoryPicker className="min-w-0 flex-1" target={c.kind} value={c.category} onChange={(category) => onChange({ ...c, category })} />
        {c.kind === 'person' && (
          <select
            className="h-8 shrink-0 rounded-md bg-muted/60 px-1 text-sm outline-none"
            value={c.dir}
            title="Richtung, vom Kontakt aus gesehen"
            onChange={(e) => onChange({ ...c, dir: e.target.value as Conn['dir'] })}
          >
            <option value="both">↔</option>
            <option value="out">→</option>
            <option value="in">←</option>
          </select>
        )}
      </div>
      {c.role && <p className="text-xs text-muted-foreground">Rolle: {c.role}</p>}
    </div>
  )
}
