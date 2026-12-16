import { ArrowRight, Check, CircleCheck, Loader2, Plus, Search, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { fieldsFor, type FieldDef } from '@/model/fields'
import { matchesName } from '@/model/filter'
import { categoryOf, collator, displayName, getThing, kindOf, liveThings, personSubInfo } from '@/model/ops'
import { KIND } from '@/model/schema'
import { cardsByMatch, photoReplaces, runImport, withTarget, type Candidate, type Conn, type FieldChange, type ImportCard, type ImportRequest, type Plan } from '@/model/vcardImport'
import { cn } from '@/lib/utils'
import { CategoryPicker, Dot } from './Categories'
import { LabelInput } from './Fields'
import { Group } from './Grouped'
import { SocialServicePicker } from './SocialServices'
import { ThingAvatar } from './ThingAvatar'

/*
 * vCard import: every card of the file is shown like the contact editor, with only what it adds.
 * Values can be edited or left out before anything is written; the contact it goes to and every
 * connection come with their best match (badge: green when certain, orange when only likely),
 * a tap on them changes it. Several cards: a list on the left (a sheet on phones), the green
 * arrow marks one as checked and goes to the next, "Alle importieren" writes them all.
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
        'inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold text-white select-none',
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
      <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-green-500 text-white ring-2 ring-background">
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

type BadgeTone = 'green' | 'orange' | 'gray'
function Badge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[10px] font-medium whitespace-nowrap',
        tone === 'green' && 'bg-green-500/15 text-green-700 dark:text-green-400',
        tone === 'orange' && 'bg-orange-500/15 text-orange-700 dark:text-orange-400',
        tone === 'gray' && 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

const candidateBadge = (c: Candidate | undefined) =>
  !c ? null : c.score >= 1 ? <Badge tone="green">{c.why}</Badge> : <Badge tone={c.score >= 0.95 ? 'green' : 'orange'}>{`${c.why} · ${Math.round(c.score * 100)} %`}</Badge>

/** A row like in the contact list: avatar, name, a subline with badges. */
function ThingRow({ avatar, name, sub, badges, onClick, className }: { avatar: ReactNode; name: ReactNode; sub?: ReactNode; badges?: ReactNode; onClick?: () => void; className?: string }) {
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
    </Tag>
  )
}

// ------------------------------------------------------------------ choosing a person / organisation

/**
 * Small dialog: which person (or organisation) is meant. Best matches first, a search for anyone
 * else, "neu anlegen" and "nicht …". `children` go above the list (kind of connection, role).
 */
function PickDialog({
  open,
  onOpenChange,
  title,
  description,
  kind,
  candidates,
  value,
  newName,
  skipLabel,
  exclude = [],
  onPick,
  children,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description?: string
  kind: string
  candidates: Candidate[]
  value: string
  newName: string
  skipLabel: string
  exclude?: string[]
  onPick: (id: string) => void
  children?: ReactNode
}) {
  const { doc } = useApp()
  const [q, setQ] = useState('')
  const found = q.trim()
    ? liveThings(doc, kind)
        .filter(([id, t]) => !exclude.includes(id) && matchesName(t, q))
        .map(([id, t]) => ({ id, t, name: displayName(t) }))
        .sort((a, b) => collator.compare(a.name, b.name))
        .slice(0, 30)
    : []
  const sub = (id: string) => (kind === KIND.org ? 'Organisation' : personSubInfo(doc, id, getThing(doc, id), 'short'))
  const row = (id: string, label: ReactNode, avatar: ReactNode, subline?: ReactNode, badges?: ReactNode) => (
    <ThingRow
      key={id}
      avatar={avatar}
      name={label}
      sub={subline}
      badges={
        <>
          {badges}
          {value === id && <Check className="size-3.5 text-primary" />}
        </>
      }
      onClick={() => onPick(id)}
      className={cn('rounded-lg', value === id && 'bg-primary/5')}
    />
  )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        <div className="-mx-2 grid">
          {candidates.map((c) => row(c.id, c.name, <ThingAvatar thing={getThing(doc, c.id)} size={36} />, sub(c.id), candidateBadge(c)))}
          {row('new', `„${newName}“ neu anlegen`, <NewAvatar name={newName} org={kind === KIND.org} size={36} />)}
          {row('skip', skipLabel, <SkipAvatar size={36} />)}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder={kind === KIND.org ? 'Andere Organisation suchen…' : 'Andere Person suchen…'} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {found.length > 0 && <div className="-mx-2 -mt-2 grid">{found.map((f) => row(f.id, f.name, <ThingAvatar thing={f.t} size={36} />, sub(f.id)))}</div>}
      </DialogContent>
    </Dialog>
  )
}

// ------------------------------------------------------------------ one card, like the editor

/** Where the card goes: the matched contact, a new one, or nowhere. Tap to change. */
function MatchBox({ plan, onChange }: { plan: Plan; onChange: (p: Plan) => void }) {
  const { doc } = useApp()
  const [open, setOpen] = useState(false)
  const kind = plan.card.card.kind === 'org' ? KIND.org : KIND.person
  const best = plan.candidates.find((c) => c.id === plan.target)
  const t = getThing(doc, plan.target)
  return (
    <Group title="Importieren zu">
      {plan.target === 'skip' ? (
        <ThingRow avatar={<SkipAvatar size={40} />} name="Nicht importieren" sub="Tippen, um einen Kontakt zu wählen" onClick={() => setOpen(true)} />
      ) : plan.target === 'new' ? (
        <ThingRow
          avatar={<NewAvatar name={plan.card.name} org={kind === KIND.org} size={40} />}
          name={plan.card.name}
          sub="Wird neu angelegt"
          badges={plan.candidates[0] ? <Badge tone="orange">ähnlich: {plan.candidates[0].name}</Badge> : <Badge tone="green">noch nicht im Adressbuch</Badge>}
          onClick={() => setOpen(true)}
        />
      ) : (
        <ThingRow
          avatar={<ThingAvatar thing={t} size={40} />}
          name={displayName(t)}
          sub={kind === KIND.org ? 'Organisation' : personSubInfo(doc, plan.target, t, 'short')}
          badges={best ? candidateBadge(best) : <Badge tone="green">ausgewählt</Badge>}
          onClick={() => setOpen(true)}
        />
      )}
      <PickDialog
        open={open}
        onOpenChange={setOpen}
        title="Zu welchem Kontakt?"
        description={`„${plan.card.name}“ aus der vCard wird diesem Kontakt hinzugefügt.`}
        kind={kind}
        candidates={plan.candidates}
        value={plan.target}
        newName={plan.card.name}
        skipLabel="Nicht importieren"
        onPick={(id) => {
          setOpen(false)
          onChange(withTarget(doc, plan, id))
        }}
      />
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
        className={cn('mt-1.5 flex size-5 shrink-0 items-center justify-center rounded-full text-white', off ? 'bg-green-500 hover:bg-green-600' : 'bg-red-500 hover:bg-red-600')}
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

/** One connection, like in the editor's list; a tap opens a small dialog to change it. */
function ConnRow({ conn: c, contactName, exclude, onChange }: { conn: Conn; contactName: string; exclude: string[]; onChange: (c: Conn) => void }) {
  const { doc } = useApp()
  const [open, setOpen] = useState(false)
  const kind = c.kind === 'org' ? KIND.org : KIND.person
  const t = getThing(doc, c.choice)
  const chosen = c.candidates.find((x) => x.id === c.choice)
  const cat = categoryOf(doc, c.category)
  const skip = c.choice === 'skip'
  const vcardSays = c.detail !== 'Verbindung' && c.detail !== 'Firma' ? c.detail : ''
  const sub = [vcardSays && `in der vCard: ${vcardSays}`, c.role].filter(Boolean).join(' · ')
  return (
    <>
      <ThingRow
        avatar={skip ? <SkipAvatar size={36} /> : c.choice === 'new' ? <NewAvatar name={c.name} org={c.kind === 'org'} size={36} /> : <ThingAvatar thing={t} size={36} />}
        name={<span className={cn(skip && 'text-muted-foreground line-through')}>{c.choice === 'new' || skip ? c.name : displayName(t)}</span>}
        sub={sub || undefined}
        badges={
          <>
            {skip ? <Badge tone="gray">wird nicht verbunden</Badge> : c.choice === 'new' ? <Badge tone="gray">neu</Badge> : (candidateBadge(chosen) ?? <Badge tone="green">ausgewählt</Badge>)}
            <span className={cn('inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground', skip && 'line-through')}>
              <Dot color={cat.color} className="size-2" />
              {cat.label}
            </span>
          </>
        }
        onClick={() => setOpen(true)}
      />
      <PickDialog
        open={open}
        onOpenChange={setOpen}
        title={c.kind === 'org' ? 'Welche Organisation?' : 'Welche Person?'}
        description={`In der vCard: ${vcardSays ? `${vcardSays} ` : ''}„${c.name}“`}
        kind={kind}
        candidates={c.candidates}
        value={c.choice}
        newName={c.name}
        skipLabel="Nicht verbinden"
        exclude={exclude}
        onPick={(choice) => {
          onChange({ ...c, choice })
          setOpen(false)
        }}
      >
        <div className="grid gap-2 rounded-xl bg-muted/50 p-2.5 text-sm">
          <div className="flex items-center gap-2">
            <span className="max-w-24 shrink-0 truncate text-muted-foreground">{contactName.split(' ')[0]}</span>
            <CategoryPicker className="min-w-0 flex-1" target={c.kind} value={c.category} onChange={(category) => onChange({ ...c, category })} />
          </div>
          {c.kind === 'org' && <Input placeholder="Rolle, z. B. Trainerin" value={c.role ?? ''} onChange={(e) => onChange({ ...c, role: e.target.value || undefined })} />}
        </div>
      </PickDialog>
    </>
  )
}

function CardEditor({ plan, onChange }: { plan: Plan; onChange: (p: Plan) => void }) {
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
              className={cn('absolute -right-1 bottom-0 flex size-7 items-center justify-center rounded-full text-white ring-2 ring-background', plan.photo ? 'bg-red-500' : 'bg-green-500')}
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

      <MatchBox plan={plan} onChange={onChange} />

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

const roundButton = 'flex size-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-60'

/**
 * One dialog for one or many cards. single: one card into one contact (no list; the green button
 * imports it right away).
 */
export function VCardImportDialog({ request, single, onClose, onDone }: { request: ImportRequest; single?: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const { doc, user, compact } = useApp()
  const [plans, setPlans] = useState(() => [...request.plans].sort((a, b) => collator.compare(a.card.name, b.card.name)))
  const [index, setIndex] = useState(0)
  const [reviewed, setReviewed] = useState<Set<number>>(() => new Set())
  const [listOpen, setListOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const multi = !single && plans.length > 1
  const plan = plans[index]
  const showList = multi && (!compact || listOpen)

  const run = async () => {
    setBusy(true)
    onDone(await runImport(doc, user, multi ? plans : [plan]))
    onClose()
  }
  const next = () => {
    const done = new Set(reviewed).add(index)
    setReviewed(done)
    const after = [...plans.keys()].find((i) => i > index && !done.has(i)) ?? [...plans.keys()].find((i) => !done.has(i))
    if (after !== undefined) setIndex(after)
  }
  const go = (i: number) => {
    setIndex(i)
    setListOpen(false)
  }

  const list = (
    <div className={cn('flex min-h-0 flex-col bg-sidebar', compact ? 'absolute inset-0 z-10' : 'w-72 shrink-0 border-r')}>
      <div className="flex h-16 shrink-0 items-center gap-3 px-3">
        <button className={cn(roundButton, 'bg-muted hover:bg-muted/70')} title={compact ? 'Liste schließen' : 'Schließen'} onClick={compact ? () => setListOpen(false) : onClose}>
          <X className="size-5" />
        </button>
        <span className="text-xs text-muted-foreground">
          {reviewed.size} von {plans.length} angeschaut
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-20">
        {plans.map((p, i) => {
          const best = p.candidates.find((c) => c.id === p.target)
          return (
            <button
              key={i}
              className={cn('mx-1.5 flex w-[calc(100%-0.75rem)] items-center gap-3 rounded-lg px-2 py-2 text-left', i === index ? 'bg-blue-600 text-white' : 'hover:bg-sidebar-accent')}
              onClick={() => go(i)}
            >
              <span className="relative shrink-0">
                <CardAvatar card={p.card} size={38} />
                {reviewed.has(i) && <CircleCheck className={cn('absolute -right-1 -bottom-1 size-[18px] rounded-full fill-green-500 text-white ring-2', i === index ? 'ring-blue-600' : 'ring-sidebar')} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium">{p.card.name}</span>
                <span className={cn('flex items-center gap-1.5 text-xs', i === index ? 'text-white/80' : 'text-muted-foreground')}>
                  {best && best.score < 0.95 && <span className="size-1.5 shrink-0 rounded-full bg-orange-500" title="unsicher" />}
                  <span className="truncate">{p.target === 'skip' ? 'wird nicht importiert' : p.target === 'new' ? 'neu' : `zu ${displayName(getThing(doc, p.target))}`}</span>
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'flex gap-0 overflow-hidden bg-muted p-0 dark:bg-background',
          compact ? 'h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)]' : multi ? 'h-[min(860px,90dvh)] sm:max-w-4xl' : 'h-[min(860px,90dvh)] sm:max-w-lg',
        )}
      >
        <DialogTitle className="sr-only">vCard importieren</DialogTitle>
        {showList && list}
        <div className="relative flex min-w-0 flex-1 flex-col">
          <div className="grid h-16 shrink-0 grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 px-3">
            {multi && !compact ? (
              <span />
            ) : (
              <button className={cn(roundButton, 'bg-background hover:bg-background/70')} title="Schließen" onClick={onClose}>
                <X className="size-5" />
              </button>
            )}
            <button className="min-w-0 text-center" onClick={() => setListOpen(true)} disabled={!(multi && compact)}>
              <span className="block truncate text-sm font-semibold">{plan.card.name}</span>
              <span className="block text-xs text-muted-foreground">{multi ? `${index + 1} von ${plans.length}` : 'vCard importieren'}</span>
            </button>
            {multi ? (
              <button className={cn(roundButton, 'bg-green-500 text-white hover:bg-green-600')} title="Angeschaut, weiter" onClick={next}>
                <ArrowRight className="size-5" strokeWidth={3} />
              </button>
            ) : (
              <button className={cn(roundButton, 'bg-green-500 text-white hover:bg-green-600')} title="Übernehmen" onClick={run} disabled={busy}>
                {busy ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" strokeWidth={3} />}
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <CardEditor key={index} plan={plan} onChange={(p) => setPlans((ps) => ps.map((x, i) => (i === index ? p : x)))} />
          </div>
          {multi && (
            <Button
              className="absolute right-4 bottom-4 h-11 rounded-full bg-green-500 px-5 text-base text-white shadow-lg hover:bg-green-600"
              onClick={() => (reviewed.size === plans.length ? run() : setConfirm(true))}
              disabled={busy}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Check strokeWidth={3} />} Alle importieren
            </Button>
          )}
        </div>
        <Dialog open={confirm} onOpenChange={setConfirm}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Wirklich alle importieren?</DialogTitle>
              <DialogDescription>
                Du hast {plans.length - reviewed.size} von {plans.length} Kontakten noch nicht überprüft. Sie werden so importiert, wie sie gerade zugeordnet sind.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setConfirm(false)}>
                Nein
              </Button>
              <Button
                className="bg-green-500 text-white hover:bg-green-600"
                onClick={() => {
                  setConfirm(false)
                  void run()
                }}
              >
                Ja, alle importieren
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Import at a contact from a file with several cards: pick the card for this contact, or import
 * them all (then each goes to its own best match).
 */
export function CardChooserDialog({ request, contactId, onPick, onAll, onClose }: { request: ImportRequest; contactId: string; onPick: (card: ImportCard) => void; onAll: () => void; onClose: () => void }) {
  const { doc } = useApp()
  const sorted = cardsByMatch(doc, request.cards, contactId)
  const contact = getThing(doc, contactId)
  const first = kindOf(contact) === KIND.org ? displayName(contact) : displayName(contact).split(' ')[0]
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{request.cards.length} Kontakte in der Datei</DialogTitle>
          <DialogDescription>Welcher gehört zu {displayName(contact)}? Oder alle importieren, jeder zu seinem passenden Kontakt.</DialogDescription>
        </DialogHeader>
        <div className="-mx-2 grid">
          {sorted.map(({ c, score }, i) => (
            <ThingRow
              key={i}
              className="rounded-lg"
              avatar={<CardAvatar card={c} size={36} />}
              name={c.name}
              sub={c.card.kind === 'org' ? 'Organisation' : [c.card.title, c.card.org].filter(Boolean).join(' bei ') || undefined}
              badges={score > 0 ? <Badge tone={score >= 0.95 ? 'green' : 'orange'}>{`passt zu ${first} · ${Math.round(score * 100)} %`}</Badge> : null}
              onClick={() => onPick(c)}
            />
          ))}
        </div>
        <Button variant="secondary" onClick={onAll}>
          Alle {request.cards.length} importieren…
        </Button>
      </DialogContent>
    </Dialog>
  )
}
