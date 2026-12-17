import { ArrowRight, Check, CircleCheck, Loader2, Plus, Search, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { fieldsFor, type FieldDef } from '@/model/fields'
import { matchesName } from '@/model/filter'
import { categoryOf, collator, displayName, getThing, liveThings, personSubInfo, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { cardsByMatch, photoReplaces, runImport, withTarget, type Candidate, type Conn, type FieldChange, type ImportCard, type ImportRequest, type Plan } from '@/model/vcardImport'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { LabelInput } from './Fields'
import { appleGreen, Group } from './Grouped'
import { ConnectionDialog } from './ConnectionDialog'
import { MatchBadge } from './MatchBadge'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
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
        .filter(([id, t]) => !exclude.includes(id) && matchesName(t, q))
        .map(([id, t]) => ({ id, t, name: displayName(t) }))
        .sort((a, b) => collator.compare(a.name, b.name))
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
          sub={plan.candidates[0] ? `Wird neu angelegt · ähnlich: ${plan.candidates[0].name}` : 'Wird neu angelegt, noch nicht im Adressbuch'}
          onClick={() => setOpen(true)}
        />
      ) : (
        <ThingRow
          avatar={<ThingAvatar thing={t} size={40} />}
          name={displayName(t)}
          sub={kind === KIND.org ? 'Organisation' : personSubInfo(doc, plan.target, t, 'short')}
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
                onChange(withTarget(doc, plan, id))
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
        <MatchBox plan={plan} onChange={onChange} />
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
  const close = (
    <RoundButton title="Schließen" onClick={onClose}>
      <X className="size-5" />
    </RoundButton>
  )
  const importAll = (
    <button
      className={cn('flex h-11 items-center gap-2 rounded-full px-5 text-base font-medium shadow-lg transition active:scale-95 disabled:opacity-60', appleGreen)}
      onClick={() => (reviewed.size === plans.length ? run() : setConfirm(true))}
      disabled={busy}
    >
      {busy ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" strokeWidth={3} />} Alle importieren
    </button>
  )

  const list = (
    <div className={cn('relative flex min-h-0 flex-col bg-sidebar', compact ? 'absolute inset-0 z-10 pt-[env(safe-area-inset-top)]' : 'w-72 shrink-0 border-r')}>
      <div className="flex h-16 shrink-0 items-center gap-3 px-3">
        {compact ? (
          <RoundButton title="Liste schließen" onClick={() => setListOpen(false)}>
            <X className="size-5" />
          </RoundButton>
        ) : (
          close
        )}
        <span className="text-xs text-muted-foreground">
          {reviewed.size} von {plans.length} angeschaut
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-24">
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
                {reviewed.has(i) && <CircleCheck className={cn('absolute -right-1 -bottom-1 size-[18px] rounded-full fill-[#34C759] text-white ring-2', i === index ? 'ring-blue-600' : 'ring-sidebar')} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium">{p.card.name}</span>
                <span className={cn('flex items-center gap-1.5 text-xs', i === index ? 'text-white/80' : 'text-muted-foreground')}>
                  {best && best.score < 1 && <span className="size-1.5 shrink-0 rounded-full bg-orange-500" title="unsicher" />}
                  <span className="truncate">{p.target === 'skip' ? 'wird nicht importiert' : p.target === 'new' ? 'neu' : `zu ${displayName(getThing(doc, p.target))}`}</span>
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {!compact && <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center [&>*]:pointer-events-auto">{importAll}</div>}
    </div>
  )

  return (
    <SheetDialog onOpenChange={(o) => !o && !busy && onClose()} label="vCard importieren" className={multi ? 'sm:max-w-4xl' : undefined}>
      {multi && (!compact || listOpen) && list}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={multi && !compact ? undefined : close}
          title={plan.card.name}
          subtitle={multi ? `${index + 1} von ${plans.length}` : 'vCard importieren'}
          onTitleClick={multi && compact ? () => setListOpen(true) : undefined}
          right={
            multi ? (
              <RoundButton green title="Angeschaut, weiter" onClick={next}>
                <ArrowRight className="size-5" strokeWidth={3} />
              </RoundButton>
            ) : (
              <RoundButton green title="Übernehmen" onClick={run} disabled={busy}>
                {busy ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" strokeWidth={3} />}
              </RoundButton>
            )
          }
        />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <CardEditor key={index} plan={plan} onChange={(p) => setPlans((ps) => ps.map((x, i) => (i === index ? p : x)))} />
        </div>
        {multi && compact && <div className="absolute right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))]">{importAll}</div>}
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
              className={appleGreen}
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
    </SheetDialog>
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
