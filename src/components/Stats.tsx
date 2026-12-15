import { BarChart3 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { computeStats } from '@/model/stats'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { floatSurface } from './MainViewSwitch'

const pct = (x: number) => `${Math.round(x * 100)} %`
const num = (x: number, d = 1) => x.toLocaleString('de-DE', { maximumFractionDigits: d })

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      <div className="divide-y rounded-xl bg-muted/50 px-3">{children}</div>
    </section>
  )
}

function Row({ label, value, share, sub }: { label: ReactNode; value: ReactNode; share?: number; sub?: ReactNode }) {
  return (
    <div className="py-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="font-medium tabular-nums">{value}</span>
        {share !== undefined && <span className="w-12 text-right text-muted-foreground tabular-nums">{pct(share)}</span>}
      </div>
      {share !== undefined && (
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
          <div className="h-full rounded-full bg-primary/60" style={{ width: `${share * 100}%` }} />
        </div>
      )}
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

/** Numbers about the whole network: connections, degrees of separation, data coverage, contributors. */
export function StatsButton() {
  const { doc } = useApp()
  const [open, setOpen] = useState(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const s = useMemo(() => (open ? computeStats(doc) : null), [open])
  return (
    <>
      <Button variant="secondary" className={cn('h-10 hover:bg-background', floatSurface)} onClick={() => setOpen(true)}>
        <BarChart3 /> Statistik
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Statistik</DialogTitle>
            <DialogDescription>
              {s && `${s.persons} Personen · ${s.orgs} Organisationen · ${s.links} Verbindungen`}
            </DialogDescription>
          </DialogHeader>
          {s && (
            <div className="grid gap-5">
              <Section title="Verbindungen">
                <Row label="zwischen Personen" value={s.personLinks} share={s.links ? s.personLinks / s.links : 0} />
                <Row label="zu Organisationen" value={s.orgLinks} share={s.links ? s.orgLinks / s.links : 0} />
              </Section>
              <Section title="Nach Art">
                {s.categories.map((c) => (
                  <Row
                    key={c.id}
                    label={
                      <span className="flex items-center gap-2">
                        <Dot color={c.color} /> {c.label}
                      </span>
                    }
                    value={c.count}
                    share={c.share}
                    sub={c.top.length ? `am häufigsten: ${c.top.slice(0, 3).join(', ')}${c.top.length > 3 ? ' …' : ''} (${c.topCount}×)` : undefined}
                  />
                ))}
                {!s.categories.length && <Row label="Noch keine Verbindungen" value="" />}
              </Section>
              <Section title={s.separation.sampled ? 'Grade der Trennung (Personen, geschätzt)' : 'Grade der Trennung (Personen)'}>
                <Row label="Durchschnitt" value={`${num(s.separation.avg)} Schritte`} />
                <Row label="Kürzeste" value={`${s.separation.min} Schritt${s.separation.min === 1 ? '' : 'e'}`} />
                <Row label="Längste" value={`${s.separation.max} Schritte`} />
                <Row label="Paare, die sich erreichen" value="" share={s.separation.reachedShare} />
                <Row label="Personen ohne Verbindung" value={s.separation.isolated} />
              </Section>
              <Section title="Was wir wissen (von allen Personen)">
                {s.coverage.map((c) => (
                  <Row key={c.label} label={c.label} value={c.n} share={c.share} />
                ))}
              </Section>
              <Section title="Wer hat beigetragen">
                {s.contributors.map((c) => (
                  <Row key={c.name} label={c.name} value={num(c.n, 0)} share={c.share} />
                ))}
                <Row label={<span className="text-muted-foreground">Änderungen insgesamt</span>} value={num(s.contribTotal, 0)} />
              </Section>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
