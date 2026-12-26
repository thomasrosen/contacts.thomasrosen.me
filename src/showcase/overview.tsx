import { de } from 'react-day-picker/locale'
import type { ReactNode } from 'react'
import { ArrowRight, Heart, Plus, Share } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { AddRow, Group } from '@/components/Grouped'
import { DateInput } from '@/components/DateInput'
import { EventRow } from '@/components/EventRow'
import { FactRow } from '@/components/facts/parts'
import { FileTile, TileDefs } from '@/components/doc/FileTile'
import { FormRow } from '@/components/FormRows'
import { IconButton } from '@/components/IconButton'
import { ListRow, RowText } from '@/components/ListRow'
import { PhotoStrip } from '@/components/photo/PhotoStrip'
import { ThingAvatar } from '@/components/ThingAvatar'
import { MiniMonth } from '@/components/calendar/mini-month'
import { Stepper } from '@/components/calendar/stepper'
import { SwitchRow } from '@/components/calendar/setting-row'
import { DecisionToggle, type Decision } from '@/components/DecisionToggle'
import { TODAY } from '@/calendar-demo/data'
import { useState } from 'react'
import { eventOf } from '@/model/events'
import { liveFacts } from '@/model/facts'
import { mediaOf } from '@/model/mediaStore'
import { displayName, getThing, personSubInfo } from '@/model/ops'
import { Careful, useExamples } from './stage'
import picture from './example.webp'

const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`mb-5 break-inside-avoid overflow-hidden rounded-3xl border bg-muted p-4 dark:bg-muted/40 ${className}`}><Careful name="Übersicht">{children}</Careful></div>

/** Everything put together, the way it meets in the app. */
export function Overview() {
  const { sync: { doc }, ids } = useExamples(), thing = (id: string) => getThing(doc, id)!
  const [day, setDay] = useState(TODAY), [n, setN] = useState(3), [on, setOn] = useState(true), [date, setDate] = useState('1988-04-12'), [answer, setAnswer] = useState<Decision>('yes')
  return (
    <>
      <div className="columns-[19rem] gap-5">
        <Card>
          <div className="grid justify-items-center gap-3 py-3 text-center">
            <ThingAvatar thing={thing('mira')} size={96} />
            <h1 className="text-2xl font-semibold">Mira Sommer</h1>
            <p className="text-sm text-muted-foreground">{personSubInfo(doc, 'mira', thing('mira'))}</p>
            <div className="flex gap-2"><Button><Plus /> Verbindung</Button><Button variant="outline"><Share /> Teilen</Button></div>
          </div>
        </Card>
        <Card className="p-0!">
          <img src={picture} alt="" className="aspect-3/2 w-full object-cover" />
          <div className="flex items-center gap-2 p-4"><RowText title="Andromeda über Bergheim" sub="Belichtet mit dem kleinen Teleskop" /><IconButton title="Merken"><Heart filled /></IconButton></div>
        </Card>
        <Card>
          <Group title="Termine">{['dinner', 'night', 'meeting'].map((id) => <EventRow key={id} event={eventOf(ids[id], thing(ids[id]))} people />)}</Group>
        </Card>
        <Card className="bg-background!"><MiniMonth locale={de} day={day} onDay={setDay} /></Card>
        <Card>
          <Group title="Kontakt">
            <FormRow label="Telefon">+49 221 5550123</FormRow>
            <FormRow label="Geburtstag"><DateInput value={date} onChange={setDate} /></FormRow>
            <AddRow label="Adresse hinzufügen" onClick={() => {}} />
          </Group>
        </Card>
        <Card>
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2"><Button size="sm">Speichern</Button><Button size="sm" variant="secondary">Kopieren</Button><Button size="sm" variant="ghost">Abbrechen</Button><Button size="sm" variant="destructive">Löschen</Button></div>
            <Input placeholder="Name" />
            <div className="flex flex-wrap items-center gap-2"><Badge>Neu</Badge><Badge variant="secondary">Verein</Badge><Badge variant="outline">Entwurf</Badge><Switch checked={on} onCheckedChange={setOn} aria-label="An" /></div>
          </div>
        </Card>
        <Card>
          <div className="rounded-2xl bg-background p-1.5">
            {['jonas', 'sofia', 'amir', 'karl'].map((id) => <ListRow key={id} current={id === 'sofia'}><ThingAvatar thing={thing(id)} size={40} /><RowText title={displayName(thing(id))} sub={personSubInfo(doc, id, thing(id))} /><ArrowRight className="size-4 text-muted-foreground" /></ListRow>)}
          </div>
        </Card>
        <Card>
          <Group title="Fakten">{liveFacts(doc).slice(0, 4).map((f) => <FactRow key={f.id} fact={f} />)}</Group>
        </Card>
        <Card>
          <TileDefs />
          <div className="grid grid-cols-3 gap-3">{['doc-pdf', 'doc-table', 'doc-audio'].map((id) => <FileTile key={id} m={mediaOf(id)!} />)}</div>
        </Card>
        <Card>
          <Group title="Einstellungen">
            <SwitchRow label="Feiertage" checked={on} onChange={setOn} />
            <FormRow label="Gäste"><Stepper value={n} onChange={setN} min={0} max={9} label="Gäste" /></FormRow>
          </Group>
          <div className="pt-3"><DecisionToggle value={answer} onChange={setAnswer} /></div>
        </Card>
        <Card><PhotoStrip id="mira" /></Card>
      </div>
      <p className="text-xs text-muted-foreground">Bild: NASA/JPL-Caltech, Andromedagalaxie. Alle Namen und Daten sind erfunden.</p>
    </>
  )
}
