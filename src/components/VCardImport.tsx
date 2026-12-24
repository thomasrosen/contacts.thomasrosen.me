import { Check, ChevronDown, ChevronRight, ChevronUp, CircleX, ListFilter, Loader2, PanelLeft, Plus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { fieldsFor, type FieldDef } from '@/model/fields'
import { thingRank } from '@/model/fuzzy'
import { categoryOf, collator, displayName, getThing, liveThings, personSubInfo, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { cardsByMatch, photoReplaces, planFor, runImport, withTarget, type Candidate, type Conn, type FieldChange, type ImportCard, type ImportRequest, type Plan } from '@/model/vcardImport'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { LabelInput } from './Fields'
import { appleGreen, Group } from './Grouped'
import { ConnectionDialog } from './ConnectionDialog'
import { DECISIONS, DecisionButtons, DecisionMark, DecisionToggle, type Decision } from './DecisionToggle'
import { MatchBadge } from './MatchBadge'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { SocialServicePicker } from './SocialServices'
import { ThingAvatar } from './ThingAvatar'

/*
 * vCard import: every card of the file is shown like the contact editor, with only what it adds.
 * Values can be edited or left out before anything is written; the contact it goes to and every
 * connection come with their best match (badge: green when certain, orange when only likely),
 * a tap on them changes it. Several cards: a list on the left (a sheet on phones) with search and
 * filter; each card is Ja, Nein or offen, and only the Ja ones are imported.
 */

// ------------------------------------------------------------------ small pieces

/** object URLs of card photos, one per photo for the whole session of the dialog (cheap, a few KB each) */
const photoUrls = new WeakMap<object, string>()
function cardPhotoUrl(card: ImportCard) {
  const photo = card.card.photo
  if (!photo) return ''
  let url = photoUrls.get(photo)
  if (!url) photoUrls.set(photo, (url = URL.createObjectURL(new Blob([photo.data as BlobPart], { type: photo.mime }))))
  return url
}

const initialsOf = (name: string) => {
  const parts = name.replace(/^@/, '').split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/** Avatar of a card (its photo, else initials), the same look as ThingAvatar. */
function CardAvatar({ card, size, dim }: { card: ImportCard; size: number; dim?: boolean }) {
  const url = cardPhotoUrl(card)
  const org = card.card.kind === 'org'
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold text-white select-none align-top',
        org ? 'rounded-[22%]' : 'rounded-full',
        !url && (org ? 'bg-linear-to-b from-slate-400 to-slate-600' : 'bg-linear-to-b from-zinc-300 to-zinc-500'),
        dim && 'opacity-40 grayscale',
      )}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {url ? <img src={url} alt="" className={cn('size-full', org ? 'object-contain' : 'object-cover')} draggable={false} /> : initialsOf(card.name)}
    </span>
  )
}

/** Avatar for something that will be created: initials of the name, with a small plus. */
function NewAvatar({ name, org, size }: { name: string; org?: boolean; size: number }) {
  return (
    <span className="relative inline-flex shrink-0">
      <span
        className={cn('inline-flex items-center justify-center bg-linear-to-b font-semibold text-white', org ? 'rounded-[22%] from-slate-400 to-slate-600' : 'rounded-full from-zinc-300 to-zinc-500')}
        style={{ width: size, height: size, fontSize: size * 0.38 }}
      >
        {initialsOf(name)}
      </span>
      <span className={cn('absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full ring-2 ring-background', appleGreen)}>
        <Plus className="size-3" strokeWidth={3} />
      </span>
    </span>
  )
}

const SkipAvatar = ({ size }: { size: number }) => (
  <span className="flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground" style={{ width: size, height: size }}>
    <X className="size-4" />
  </span>
)

function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-muted-foreground">{children}</span>
}

/** A row like in the contact list: avatar, name, a subline with badges. */
function ThingRow({ avatar, name, sub, badges, right, onClick, className }: { avatar: ReactNode; name: ReactNode; sub?: ReactNode; badges?: ReactNode; right?: ReactNode; onClick?: () => void; className?: string }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={cn('flex w-full items-center gap-3 px-3 py-2 text-left', onClick && 'hover:bg-muted/50', className)} onClick={onClick}>
      {avatar}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        {(sub || badges) && (
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {sub && <span className="truncate">{sub}</span>}
            {badges}
          </span>
        )}
      </span>
      {right}
    </Tag>
  )
}

// ------------------------------------------------------------------ choosing a person / organisation

/** Best matches (with their percentage), "neu anlegen", "nicht …" and a search for anyone else. */
function PickList({
  kind,
  candidates,
  value,
  newName,
  skipLabel,
  exclude = [],
  onPick,
}: {
  kind: string
  candidates: Candidate[]
  value: string
  newName: string
  skipLabel: string
  exclude?: string[]
  onPick: (id: string) => void
}) {
  const { doc } = useApp()
  const [q, setQ] = useState('')
  const found = q.trim()
    ? liveThings(doc, kind)
        .flatMap(([id, t]) => {
          const rank = exclude.includes(id) ? null : thingRank(t, q)
          return rank === null ? [] : [{ id, t, rank, name: displayName(t) }]
        })
        .sort((a, b) => a.rank - b.rank || collator.compare(a.name, b.name))
        .slice(0, 30)
    : []
  const sub = (id: string) => (kind === KIND.org ? 'Organisation' : personSubInfo(doc, id, getThing(doc, id), 'short'))
  const row = (id: string, label: ReactNode, avatar: ReactNode, subline?: ReactNode, badge?: ReactNode) => (
    <ThingRow
      key={id}
      avatar={avatar}
      name={label}
      sub={subline}
      badges={
        <>
          {badge}
          {value === id && <Check className="size-3.5 text-primary" />}
        </>
      }
      onClick={() => onPick(id)}
      className={cn(value === id && 'bg-primary/5')}
    />
  )
  return (
    <>
      {candidates.map((c) => row(c.id, c.name, <ThingAvatar thing={getThing(doc, c.id)} size={36} />, sub(c.id), <MatchBadge c={c} />))}
      {row('new', `„${newName}“ neu anlegen`, <NewAvatar name={newName} org={kind === KIND.org} size={36} />)}
      {row('skip', skipLabel, <SkipAvatar size={36} />)}
      <div className="relative px-3 py-2">
        <Search className="pointer-events-none absolute top-1/2 left-5.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          className="h-9 w-full rounded-lg bg-muted/60 pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground"
          placeholder={kind === KIND.org ? 'Andere Organisation suchen…' : 'Andere Person suchen…'}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {found.map((f) => row(f.id, f.name, <ThingAvatar thing={f.t} size={36} />, sub(f.id)))}
    </>
  )
}

// ------------------------------------------------------------------ one card, like the editor

/** ✓ in a circle: the chosen one of a few rows */
const Chosen = ({ on }: { on: boolean }) => (
  <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full', on ? appleGreen : 'border-2 border-muted-foreground/30')}>{on && <Check className="size-4" strokeWidth={3} />}</span>
)

/**
 * Where the card goes: the matched contact, a new one, or nowhere. Tap to change. With `choice`
 * (one card, not meant for a certain contact) the match and „neu anlegen“ stand next to each other.
 */
function MatchBox({ plan, choice, onChange }: { plan: Plan; choice?: boolean; onChange: (p: Plan) => void }) {
  const { doc } = useApp()
  const [open, setOpen] = useState(false)
  // the contact offered next to „neu anlegen“ stays while the new one is chosen
  const [offered, setOffered] = useState(() => (getThing(doc, plan.target) ? plan.target : (plan.candidates[0]?.id ?? '')))
  const kind = plan.card.card.kind === 'org' ? KIND.org : KIND.person
  const best = plan.candidates.find((c) => c.id === plan.target)
  const t = getThing(doc, plan.target)
  const subOf = (id: string) => (kind === KIND.org ? 'Organisation' : personSubInfo(doc, id, getThing(doc, id), 'short'))
  const offeredMatch = plan.candidates.find((c) => c.id === offered)
  const pick = (id: string) => {
    if (getThing(doc, id)) setOffered(id)
    if (id !== plan.target) onChange(withTarget(doc, plan, id))
  }
  return (
    <Group title="Importieren zu">
      {choice && offered && plan.target !== 'skip' ? (
        <>
          <ThingRow
            avatar={<ThingAvatar thing={getThing(doc, offered)} size={40} />}
            name={displayName(getThing(doc, offered))}
            sub={subOf(offered)}
            badges={offeredMatch ? <MatchBadge c={offeredMatch} /> : <Badge>selbst gewählt</Badge>}
            right={<Chosen on={plan.target === offered} />}
            onClick={() => pick(offered)}
          />
          <ThingRow
            avatar={<NewAvatar name={plan.card.name} org={kind === KIND.org} size={40} />}
            name={`„${plan.card.name}“ neu anlegen`}
            right={<Chosen on={plan.target === 'new'} />}
            onClick={() => pick('new')}
          />
          <button className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm hover:bg-muted/50" onClick={() => setOpen(true)}>
            Anderer Kontakt… <ChevronRight className="size-4 text-muted-foreground" />
          </button>
        </>
      ) : plan.target === 'skip' ? (
        <ThingRow avatar={<SkipAvatar size={40} />} name="Nicht importieren" sub="Tippen, um einen Kontakt zu wählen" onClick={() => setOpen(true)} />
      ) : plan.target === 'new' ? (
        <ThingRow
          avatar={<NewAvatar name={plan.card.name} org={kind === KIND.org} size={40} />}
          name={plan.card.name}
          sub={plan.candidates[0] ? `Wird neu angelegt · ähnlich: ${plan.candidates[0].name}` : 'Wird neu angelegt, noch nicht im Adressbuch'}
          onClick={() => setOpen(true)}
        />
      ) : (
        <ThingRow
          avatar={<ThingAvatar thing={t} size={40} />}
          name={displayName(t)}
          sub={subOf(plan.target)}
          badges={best ? <MatchBadge c={best} /> : <Badge>selbst gewählt</Badge>}
          onClick={() => setOpen(true)}
        />
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto px-2 sm:max-w-sm">
          <DialogHeader className="px-2">
            <DialogTitle>Zu welchem Kontakt?</DialogTitle>
            <DialogDescription>„{plan.card.name}“ aus der vCard wird diesem Kontakt hinzugefügt.</DialogDescription>
          </DialogHeader>
          <div className="grid">
            <PickList
              kind={kind}
              candidates={plan.candidates}
              value={plan.target}
              newName={plan.card.name}
              skipLabel="Nicht importieren"
              onPick={(id) => {
                setOpen(false)
                pick(id)
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </Group>
  )
}

const NAME_KEYS = ['prefix', 'givenName', 'additionalName', 'familyName', 'suffix', 'nickname', 'name']
const LIST_ORDER = ['social', 'tel', 'email', 'adr', 'url', 'date', 'title']

/** One value: [–/+] label value, like a row in the editor; left out it is struck through. */
function FieldRow({ f, def, caption, onChange }: { f: FieldChange; def: FieldDef; caption?: boolean; onChange: (f: FieldChange) => void }) {
  const off = !f.include
  const input = def.input === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(f.value) ? 'text' : def.input === 'note' ? 'text' : def.input
  return (
    <div className={cn('flex items-start gap-2 px-3 py-1.5', off && 'bg-muted/30')}>
      <button
        className={cn('mt-1.5 flex size-5 shrink-0 items-center justify-center rounded-full text-white', off ? appleGreen : 'bg-red-500 hover:bg-red-600')}
        title={off ? 'Doch übernehmen' : 'Nicht übernehmen'}
        onClick={() => onChange({ ...f, include: !f.include })}
      >
        {off ? <Plus className="size-3.5" strokeWidth={3} /> : <span className="h-[3px] w-2.5 rounded-full bg-white" />}
      </button>
      {caption ? null : def.key === 'social' ? (
        <SocialServicePicker value={f.label ?? ''} onChange={(label) => onChange({ ...f, label })} />
      ) : def.labels ? (
        <LabelInput def={def} value={f.label ?? ''} onChange={(label) => onChange({ ...f, label })} />
      ) : null}
      <div className={cn('min-w-0 flex-1', off && 'opacity-50')}>
        {caption && <span className="-mb-1 block pt-0.5 text-[10px] leading-none text-muted-foreground/60">{def.label}</span>}
        {def.key === 'note' ? (
          <textarea
            rows={Math.min(6, f.value.split('\n').length + 1)}
            className={cn('w-full resize-none bg-transparent py-1 text-sm outline-none', off && 'line-through')}
            value={f.value}
            onChange={(e) => onChange({ ...f, value: e.target.value })}
          />
        ) : (
          <input className={cn('w-full bg-transparent py-1 text-sm outline-none', off && 'line-through')} type={input} value={f.value} onChange={(e) => onChange({ ...f, value: e.target.value })} />
        )}
        {f.replaces && <span className="block pb-1 text-xs text-muted-foreground">statt „{f.replaces}“ (bleibt im Verlauf)</span>}
      </div>
    </div>
  )
}

/** One connection, like in the editor's list; a tap opens the connection dialog. */
function ConnRow({ conn: c, contactName, exclude, onChange }: { conn: Conn; contactName: string; exclude: string[]; onChange: (c: Conn) => void }) {
  const { doc } = useApp()
  const [before, setBefore] = useState<Conn | null>(null)
  const kind = c.kind === 'org' ? KIND.org : KIND.person
  const t = getThing(doc, c.choice)
  const chosen = c.candidates.find((x) => x.id === c.choice)
  const cat = categoryOf(doc, c.category)
  const skip = c.choice === 'skip'
  const vcardSays = c.detail !== 'Verbindung' && c.detail !== 'Firma' ? c.detail : ''
  const otherName = c.choice === 'new' || skip ? c.name : displayName(t)
  const short = (n: string, th = t) => (c.kind === 'person' && th && val(th, 'givenName')) || n.split(' ')[0] || n
  const sub = [vcardSays && `in der vCard: ${vcardSays}`, c.role].filter(Boolean).join(' · ')
  return (
    <>
      <ThingRow
        avatar={skip ? <SkipAvatar size={36} /> : c.choice === 'new' ? <NewAvatar name={c.name} org={c.kind === 'org'} size={36} /> : <ThingAvatar thing={t} size={36} />}
        name={<span className={cn(skip && 'text-muted-foreground line-through')}>{otherName}</span>}
        sub={sub || undefined}
        badges={
          <>
            {skip ? <Badge>wird nicht verbunden</Badge> : c.choice === 'new' ? <Badge>neu</Badge> : chosen ? <MatchBadge c={chosen} /> : <Badge>selbst gewählt</Badge>}
            <span className={cn('inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground', skip && 'line-through')}>
              <Dot color={cat.color} className="size-2" />
              {cat.label}
            </span>
          </>
        }
        onClick={() => setBefore(c)}
      />
      <ConnectionDialog
        open={!!before}
        onOpenChange={(o) => !o && setBefore(null)}
        onCancel={() => before && onChange(before)}
        from={contactName.split(' ')[0]}
        to={skip ? '…' : c.kind === 'org' ? otherName : short(otherName)}
        target={c.kind}
        value={c}
        onChange={(d) => onChange({ ...c, ...d })}
        other={
          <Group title={vcardSays ? `In der vCard: ${vcardSays} „${c.name}“` : `In der vCard: „${c.name}“`}>
            <PickList kind={kind} candidates={c.candidates} value={c.choice} newName={c.name} skipLabel="Nicht verbinden" exclude={exclude} onPick={(choice) => onChange({ ...c, choice })} />
          </Group>
        }
      />
    </>
  )
}

function CardEditor({ plan, choice, onChange }: { plan: Plan; choice?: boolean; onChange: (p: Plan) => void }) {
  const { doc } = useApp()
  const photoUrl = cardPhotoUrl(plan.card)
  const kind = plan.card.card.kind === 'org' ? KIND.org : KIND.person
  const defs = fieldsFor(kind)
  const t = getThing(doc, plan.target)
  const setField = (f: FieldChange) => onChange({ ...plan, fields: plan.fields.map((x) => (x.id === f.id ? f : x)) })
  const setConn = (c: Conn) => onChange({ ...plan, conns: plan.conns.map((x) => (x.key === c.key ? c : x)) })
  const fieldsOf = (keys: string[]) => plan.fields.filter((f) => keys.includes(f.key)).sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key))
  const names = fieldsOf(NAME_KEYS)
  const notes = fieldsOf(['note'])
  const orgs = plan.conns.filter((c) => c.kind === 'org')
  const people = plan.conns.filter((c) => c.kind === 'person')
  const skipped = plan.target === 'skip'
  const exclude = plan.target !== 'new' && !skipped ? [plan.target] : []
  const contactName = plan.target === 'new' || skipped ? plan.card.name : displayName(t)
  const nothing = !plan.fields.length && !plan.conns.length && !plan.card.card.photo

  return (
    <div className="pb-24">
      <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
        <span className="relative">
          <CardAvatar card={plan.card} size={96} dim={!!photoUrl && !plan.photo} />
          {photoUrl && (
            <button
              className={cn('absolute -right-1 bottom-0 flex size-7 items-center justify-center rounded-full text-white ring-2 ring-background', plan.photo ? 'bg-red-500' : appleGreen)}
              title={plan.photo ? 'Foto nicht übernehmen' : 'Foto übernehmen'}
              onClick={() => onChange({ ...plan, photo: !plan.photo })}
            >
              {plan.photo ? <span className="h-[3px] w-3 rounded-full bg-white" /> : <Plus className="size-4" strokeWidth={3} />}
            </button>
          )}
        </span>
        {photoUrl && (
          <p className="text-xs text-muted-foreground">
            {plan.photo ? 'Foto wird übernommen' : 'Foto wird nicht übernommen'}
            {plan.photo && photoReplaces(doc, plan) ? ' (das bisherige bleibt in der Fotoliste)' : ''}
          </p>
        )}
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">{plan.card.name}</h2>
        <p className="text-sm text-muted-foreground">{kind === KIND.org ? 'Organisation' : [plan.card.card.title, plan.card.card.org].filter(Boolean).join(' bei ') || 'aus der vCard'}</p>
      </div>

      <div className="pb-4">
        <MatchBox plan={plan} choice={choice} onChange={onChange} />
      </div>

      {skipped ? (
        <p className="px-6 text-center text-sm text-muted-foreground">Diese Karte wird nicht importiert.</p>
      ) : (
        <>
          {nothing && <p className="px-6 pb-4 text-center text-sm text-muted-foreground">Alles aus dieser vCard ist schon da.</p>}
          {names.length > 0 && (
            <Group>
              {names.map((f) => (
                <FieldRow key={f.id} f={f} def={defs[f.key]} caption onChange={setField} />
              ))}
            </Group>
          )}
          {LIST_ORDER.map((key) => {
            const list = fieldsOf([key])
            const def = defs[key] ?? fieldsFor(KIND.person)[key]
            return list.length > 0 && def ? (
              <Group key={key}>
                {list.map((f) => (
                  <FieldRow key={f.id} f={f} def={def} caption={!def.labels} onChange={setField} />
                ))}
              </Group>
            ) : null
          })}
          {notes.length > 0 && (
            <Group title="Notizen">
              {notes.map((f) => (
                <FieldRow key={f.id} f={f} def={defs.note} caption onChange={setField} />
              ))}
            </Group>
          )}
          {orgs.length > 0 && (
            <Group title="Experience">
              {orgs.map((c) => (
                <ConnRow key={c.key} conn={c} contactName={contactName} exclude={exclude} onChange={setConn} />
              ))}
            </Group>
          )}
          {people.length > 0 && (
            <Group title={`Verbindungen (${people.length})`}>
              {people.map((c) => (
                <ConnRow key={c.key} conn={c} contactName={contactName} exclude={exclude} onChange={setConn} />
              ))}
            </Group>
          )}
          <p className="px-6 text-center text-xs text-muted-foreground">Es wird nur hinzugefügt, nichts gelöscht. Was nicht stimmt, lässt sich danach im Kontakt entfernen.</p>
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ the dialog

type Filter = 'all' | Decision

/** „12 Ja · 3 Nein · 9 offen“ as small coloured symbols with numbers */
function DecisionCounts({ counts }: { counts: Record<Decision, number> }) {
  return (
    <span className="flex items-center gap-2.5 text-xs text-muted-foreground tabular-nums">
      {ORDER.map((d) => (
          <span key={d.value} className="flex items-center gap-1" title={`${counts[d.value]} ${d.label}`}>
            <d.Icon className={cn('size-3.5', d.text)} strokeWidth={3} />
            {counts[d.value]} {d.value === 'open' ? 'offen' : d.label}
          </span>
        ))}
    </span>
  )
}

/** Ja · Nein · offen: the order of counts, menu and filter */
const ORDER = [2, 0, 1].map((i) => DECISIONS[i])

const nextDecision: Record<Decision, Decision> = { open: 'yes', yes: 'no', no: 'open' }

/**
 * One dialog for one or many cards. single: one card into one contact (no list; the green button
 * imports it right away). Many: every card is Ja, Nein or offen (start), only Ja is imported.
 * Moving between cards (‹ › or ⌃ ⌄) never decides anything.
 */
export function VCardImportDialog({ request, single, onClose, onDone }: { request: ImportRequest; single?: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const { doc, user, compact } = useApp()
  const [plans, setPlans] = useState(() => [...request.plans].sort((a, b) => collator.compare(a.card.name, b.card.name)))
  const [decisions, setDecisions] = useState<Decision[]>(() => plans.map(() => 'open'))
  const [index, setIndex] = useState(0)
  const [listOpen, setListOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [swipe, setSwipe] = useState(0)
  const [enter, setEnter] = useState<'left' | 'right' | null>(null)
  const touch = useRef<{ x: number; y: number; id: number; horizontal?: boolean } | null>(null)
  const multi = !single && plans.length > 1
  const plan = plans[index]

  const counts = { yes: 0, no: 0, open: 0 } as Record<Decision, number>
  for (const d of decisions) counts[d]++
  const q = query.trim().toLowerCase()
  const targetName = (p: Plan) => (p.target === 'skip' ? 'wird nicht zugeordnet' : p.target === 'new' ? 'neu' : `zu ${displayName(getThing(doc, p.target))}`)
  const visible = [...plans.keys()].filter(
    (i) => (filter === 'all' || decisions[i] === filter) && (!q || plans[i].card.name.toLowerCase().includes(q) || targetName(plans[i]).toLowerCase().includes(q)),
  )
  // ‹ › walk the list as it is shown (search and filter), also when the current card just left it
  const prev = visible.filter((i) => i < index).at(-1)
  const next = visible.find((i) => i > index)

  const decide = (i: number, d: Decision) => setDecisions((ds) => ds.map((x, j) => (j === i ? d : x)))
  const decideAll = (d: Decision) => setDecisions((ds) => ds.map(() => d))
  const go = (i: number | undefined) => {
    if (i === undefined) return
    setEnter(i > index ? 'right' : 'left')
    setIndex(i)
    setListOpen(false)
  }

  // phone: swipe the card sideways for the next (←) or previous (→) one
  const swipeable = multi && compact
  const onTouchDown = (e: PointerEvent) => {
    if (!swipeable || e.pointerType !== 'touch' || (e.target as HTMLElement).closest('input,textarea,[contenteditable=true],[data-no-swipe]')) return
    touch.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }
  const onTouchMove = (e: PointerEvent) => {
    const t = touch.current
    if (!t || t.id !== e.pointerId) return
    const dx = e.clientX - t.x
    const dy = e.clientY - t.y
    if (t.horizontal === undefined && Math.hypot(dx, dy) > 10) t.horizontal = Math.abs(dx) > Math.abs(dy) * 1.3
    if (t.horizontal) setSwipe((dx < 0 ? next : prev) === undefined ? dx / 4 : dx)
  }
  const onTouchUp = (e: PointerEvent) => {
    const t = touch.current
    touch.current = null
    if (!t?.horizontal) return setSwipe(0)
    const dx = e.clientX - t.x
    setSwipe(0)
    if (dx < -70) go(next)
    else if (dx > 70) go(prev)
  }

  const run = async () => {
    setBusy(true)
    onDone(await runImport(doc, user, multi ? plans.filter((_, i) => decisions[i] === 'yes') : [plan]))
    onClose()
  }
  const reviewOpen = () => {
    setConfirm(false)
    setQuery('')
    setFilter('open')
    go(decisions.indexOf('open'))
  }

  // desktop: ⌃ ⌄ with the arrow keys (not while typing)
  useEffect(() => {
    if (!multi || compact) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (confirm || (t && (t.closest('input,textarea,[contenteditable=true],[role=menu]') || t.isContentEditable))) return
      const to = e.key === 'ArrowUp' ? prev : e.key === 'ArrowDown' ? next : undefined
      if (to === undefined) return
      e.preventDefault()
      setIndex(to)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [multi, compact, confirm, prev, next])

  const close = (
    <RoundButton title="Schließen" onClick={onClose}>
      <X className="size-5" />
    </RoundButton>
  )
  const importButton = (wide?: boolean) => (
    <button
      className={cn('flex h-10 shrink-0 items-center justify-center rounded-full px-4 text-[15px] font-semibold whitespace-nowrap transition active:scale-95 disabled:opacity-50', appleGreen, wide && 'h-11 px-6 shadow-lg')}
      onClick={() => setConfirm(true)}
      disabled={busy || counts.yes === 0}
    >
      {busy ? <Loader2 className="size-5 animate-spin" /> : `${counts.yes} importieren`}
    </button>
  )

  const list = (
    <div className={cn('relative flex min-h-0 flex-col bg-sidebar', compact ? 'absolute inset-0 z-10 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]' : 'w-80 shrink-0 border-r')}>
      <div className="flex shrink-0 items-center gap-3 px-3 pt-3">
        {close}
        <DropdownMenu>
          <DropdownMenuTrigger className="-mx-1.5 min-w-0 flex-1 rounded-lg px-1.5 py-1 text-left hover:bg-sidebar-accent" title="Alle markieren…">
            <span className="flex items-center gap-1 text-[15px] font-semibold">
              {plans.length} Kontakte <ChevronDown className="size-4 text-muted-foreground" />
            </span>
            <DecisionCounts counts={counts} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            {ORDER.map((d) => (
                <DropdownMenuItem key={d.value} className="py-2" onClick={() => decideAll(d.value)}>
                  <DecisionMark value={d.value} />
                  Alle als {d.value === 'open' ? 'offen' : d.label} markieren
                </DropdownMenuItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {compact && (
          <RoundButton title="Zurück zum Kontakt" onClick={() => setListOpen(false)}>
            <ChevronRight className="size-5" />
          </RoundButton>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
        <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-black/[0.06] px-3 dark:bg-white/10">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" placeholder="Suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button title="Suche leeren" onClick={() => setQuery('')}>
              <CircleX className="size-4 fill-muted-foreground text-sidebar" />
            </button>
          )}
        </label>
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', filter === 'all' ? 'bg-black/[0.06] text-muted-foreground dark:bg-white/10' : 'bg-blue-600 text-white')}
            title="Filtern"
          >
            <ListFilter className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuRadioGroup value={filter} onValueChange={(v) => setFilter(v as Filter)}>
              <DropdownMenuRadioItem value="all">Alle ({plans.length})</DropdownMenuRadioItem>
              {ORDER.map((d) => (
                  <DropdownMenuRadioItem key={d.value} value={d.value}>
                    <d.Icon className={cn('size-3.5', d.text)} strokeWidth={3} />
                    {d.value === 'open' ? 'Offen' : d.label} ({counts[d.value]})
                  </DropdownMenuRadioItem>
                ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-24">
        {visible.length === 0 && <p className="px-6 py-8 text-center text-sm text-muted-foreground">Keine Kontakte{q ? ` für „${query.trim()}“` : ''}.</p>}
        {visible.map((i) => {
          const p = plans[i]
          const best = p.candidates.find((c) => c.id === p.target)
          const on = i === index
          return (
            <div key={i} className={cn('mx-1.5 flex items-center rounded-lg', on ? 'bg-blue-600 text-white' : 'hover:bg-sidebar-accent')}>
              <button className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left" onClick={() => go(i)}>
                <CardAvatar card={p.card} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{p.card.name}</span>
                  <span className={cn('flex items-center gap-1.5 text-xs', on ? 'text-white/80' : 'text-muted-foreground')}>
                    {best && best.score < 1 && <span className="size-1.5 shrink-0 rounded-full bg-orange-500" title="unsicher" />}
                    <span className="truncate">{targetName(p)}</span>
                  </span>
                </span>
              </button>
              <button
                className="flex size-10 shrink-0 items-center justify-center"
                title={`${DECISIONS.find((d) => d.value === decisions[i])!.label} – antippen zum Ändern`}
                onClick={() => decide(i, nextDecision[decisions[i]])}
              >
                <DecisionMark value={decisions[i]} className={cn(on && 'ring-2 ring-white', on && decisions[i] === 'open' && 'border-white text-white')} />
              </button>
            </div>
          )
        })}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] flex justify-center [&>*]:pointer-events-auto">{importButton(true)}</div>
    </div>
  )

  const position = `${index + 1} von ${plans.length}`

  return (
    <SheetDialog onOpenChange={(o) => !o && !busy && onClose()} label="vCard importieren" className={multi ? 'sm:max-w-5xl' : undefined}>
      {multi && (!compact || listOpen) && list}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {!multi ? (
          <SheetHeader
            left={close}
            title={plan.card.name}
            subtitle="vCard importieren"
            right={
              <RoundButton green title="Übernehmen" onClick={run} disabled={busy}>
                {busy ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" strokeWidth={3} />}
              </RoundButton>
            }
          />
        ) : compact ? (
          <div className="flex h-16 shrink-0 items-center gap-2 px-3">
            <button className="flex min-w-0 flex-1 items-center gap-2.5 rounded-full text-left active:opacity-70" onClick={() => setListOpen(true)} title="Liste öffnen">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-background shadow-xs dark:bg-muted">
                <PanelLeft className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{plan.card.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{position}</span>
              </span>
            </button>
            {importButton()}
          </div>
        ) : (
          <div className="flex h-16 shrink-0 items-center gap-3 px-4">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{plan.card.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{position}</span>
            </span>
            <DecisionToggle value={decisions[index]} onChange={(d) => decide(index, d)} className="w-64" />
            <RoundButton title="Vorheriger (↑)" onClick={() => go(prev)} disabled={prev === undefined}>
              <ChevronUp className="size-5" />
            </RoundButton>
            <RoundButton title="Nächster (↓)" onClick={() => go(next)} disabled={next === undefined}>
              <ChevronDown className="size-5" />
            </RoundButton>
          </div>
        )}
        {multi && compact && (
          <div className="mx-4 mb-1 flex h-1 shrink-0 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/10" title={`${counts.yes} Ja · ${counts.no} Nein · ${counts.open} offen`}>
            <span className="bg-[#34C759] transition-[width] dark:bg-[#30D158]" style={{ width: `${(100 * counts.yes) / plans.length}%` }} />
            <span className="bg-[#FF3B30] transition-[width] dark:bg-[#FF453A]" style={{ width: `${(100 * counts.no) / plans.length}%` }} />
          </div>
        )}
        <div
          className={cn('min-h-0 flex-1 overflow-x-hidden overflow-y-auto', swipeable && 'touch-pan-y pb-32')}
          onPointerDown={onTouchDown}
          onPointerMove={onTouchMove}
          onPointerUp={onTouchUp}
          onPointerCancel={() => {
            touch.current = null
            setSwipe(0)
          }}
        >
          <div
            key={index}
            className={cn(!swipe && 'transition-transform duration-200', enter && 'animate-in fade-in-0 duration-200', enter === 'right' && 'slide-in-from-right-10', enter === 'left' && 'slide-in-from-left-10')}
            style={swipe ? { transform: `translateX(${swipe}px) rotate(${swipe / 60}deg)`, opacity: 1 - Math.min(0.5, Math.abs(swipe) / 600) } : undefined}
          >
            <CardEditor plan={plan} choice={!single && !multi} onChange={(p) => setPlans((ps) => ps.map((x, i) => (i === index ? p : x)))} />
          </div>
        </div>
        {multi && compact && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-muted via-muted/80 to-transparent pt-10 pb-[calc(1rem+env(safe-area-inset-bottom))] dark:from-background dark:via-background/80 [&>*]:pointer-events-auto">
            <DecisionButtons value={decisions[index]} onChange={(d) => decide(index, d)} />
          </div>
        )}
      </div>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {counts.yes} {counts.yes === 1 ? 'Kontakt' : 'Kontakte'} importieren?
            </DialogTitle>
          </DialogHeader>
          <ul className="grid gap-2.5 text-sm">
            {counts.open > 0 && (
              <li className="flex items-start gap-2.5">
                <DecisionMark value="open" />
                <span>
                  <b>{counts.open} noch offen.</b> Die hast du noch nicht entschieden, sie werden nicht importiert.
                </span>
              </li>
            )}
            {counts.no > 0 && (
              <li className="flex items-start gap-2.5">
                <DecisionMark value="no" />
                <span>
                  <b>{counts.no} mit Nein</b> werden nicht importiert.
                </span>
              </li>
            )}
            <li className="flex items-start gap-2.5">
              <DecisionMark value="yes" />
              <span>
                <b>{counts.yes} mit Ja</b> {counts.yes === 1 ? 'wird' : 'werden'} importiert.
              </span>
            </li>
          </ul>
          <div className="grid gap-2 pt-2">
            <Button
              className={cn('h-11 rounded-full text-[15px]', appleGreen)}
              onClick={() => {
                setConfirm(false)
                void run()
              }}
            >
              {counts.yes} importieren
            </Button>
            {counts.open > 0 && (
              <Button variant="secondary" className="h-11 rounded-full text-[15px]" onClick={reviewOpen}>
                Die {counts.open} offenen anschauen
              </Button>
            )}
            <Button variant="ghost" className="h-11 rounded-full text-[15px]" onClick={() => setConfirm(false)}>
              Abbrechen
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </SheetDialog>
  )
}

/**
 * Import at a contact from a file with several cards: pick the card for this contact, or import
 * them all (then each goes to its own best match).
 */
function CardChooserDialog({ request, contactId, onPick, onAll, onClose }: { request: ImportRequest; contactId: string; onPick: (card: ImportCard) => void; onAll: () => void; onClose: () => void }) {
  const { doc } = useApp()
  const sorted = cardsByMatch(doc, request.cards, contactId)
  const contact = getThing(doc, contactId)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto px-2 sm:max-w-sm">
        <DialogHeader className="px-2">
          <DialogTitle>{request.cards.length} Kontakte in der Datei</DialogTitle>
          <DialogDescription>Welcher gehört zu {displayName(contact)}? Oder alle importieren, jeder zu seinem passenden Kontakt.</DialogDescription>
        </DialogHeader>
        <div className="grid">
          {sorted.map(({ c, match }, i) => (
            <ThingRow
              key={i}
              className="rounded-lg"
              avatar={<CardAvatar card={c} size={36} />}
              name={c.name}
              sub={c.card.kind === 'org' ? 'Organisation' : [c.card.title, c.card.org].filter(Boolean).join(' bei ') || undefined}
              badges={match ? <MatchBadge c={match} /> : null}
              onClick={() => onPick(c)}
            />
          ))}
        </div>
        <Button variant="secondary" className="mx-2" onClick={onAll}>
          Alle {request.cards.length} importieren…
        </Button>
      </DialogContent>
    </Dialog>
  )
}

/** Import into one contact: a single card goes straight to it, of several one is chosen first. */
export function ContactImport({ request, contactId, onClose, onDone }: { request: ImportRequest; contactId: string; onClose: () => void; onDone: (message: string) => void }) {
  const { doc } = useApp()
  const into = (card: ImportCard) => ({ single: true, request: { cards: request.cards, plans: [planFor(doc, card, contactId)] } })
  const [chosen, setChosen] = useState<{ single: boolean; request: ImportRequest } | null>(() => (request.cards.length === 1 ? into(request.cards[0]) : null))
  if (!chosen) return <CardChooserDialog request={request} contactId={contactId} onClose={onClose} onPick={(card) => setChosen(into(card))} onAll={() => setChosen({ single: false, request })} />
  return <VCardImportDialog request={chosen.request} single={chosen.single} onClose={onClose} onDone={onDone} />
}
