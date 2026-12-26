import { tr } from '@/i18n'
import { Building, CalendarDays, Ellipsis, Image as ImageIcon, Lightbulb, Link, MapPin, User } from '@/components/icons'
import { useEffect, useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, MenuItem, MenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { createFact, dismissSuggestion, isOpen, liveFacts, mediaIn, pagesOf, suggestionsOf, type Draft, type Fact, type Suggestion, type SuggestionPart } from '@/model/facts'
import { displayName, getThing, kindOf, softDeleteThing, val, whoName } from '@/model/ops'
import { useFactsBeingRead } from '@/model/factAi'
import { numbersOf, type Numbers } from '@/model/factNumbers'
import { factDate, isDateId } from '@/model/factDates'
import { factPlace, isPlaceId } from '@/model/factPlaces'
import { formatPartialDate, parseDateParts, toIsoDate } from '@/model/period'
import { hasPicture } from '@/model/media'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { KIND } from '@/model/schema'
import { goCalendar } from '../calendarPlace'
import { MediaCrop } from '../photo/MediaView'
import { showPhoto } from '../photo/open'
import { ThingAvatar } from '../ThingAvatar'
import { selectionOf } from '@/state/ui'
import { fmtTime } from '../Fields'
import { Button } from '../ui/button'
import { editFact, FactEdit, loadFactEditor, useFactEdit } from './FactEdit'
import { factTextClass, isAsked, lookOf, lookOfWhen, nameOf, numbered, subOf, usePics, type MarkLink } from './marks'

/** A photo or a file, small. */
function MediaIcon({ id, size }: { id: string; size: number }) {
  useMediaVersion()
  const m = mediaOf(id)
  return (
    <span data-media={id} className="flex shrink-0 items-center justify-center overflow-hidden rounded-[22%] bg-muted text-muted-foreground" style={{ width: size, height: size }}>
      {m && hasPicture(m) ? <MediaCrop m={m} size={size} className="size-full" /> : <ImageIcon style={{ width: size * 0.55, height: size * 0.55 }} />}
    </span>
  )
}

export function MentionIcon({ id, size }: { id: string; size: number }) {
  const { doc } = useApp()
  if (mediaIn(id)) return <MediaIcon id={mediaIn(id)} size={size} />
  const t = getThing(doc, id), kind = isDateId(id) ? KIND.event : isPlaceId(id) ? KIND.place : kindOf(t)
  if (kind === KIND.person || kind === KIND.org) return <ThingAvatar thing={t} size={size} mark={false} />
  return <KindIcon kind={kind} size={size} />
}
/** What something is, where there is no picture of it. */
function KindIcon({ kind, size }: { kind: string; size: number }) {
  const Icon = kind === KIND.event ? CalendarDays : kind === KIND.place ? MapPin : kind === KIND.person ? User : kind === KIND.org ? Building : Lightbulb
  return (
    <span className={cn('flex shrink-0 items-center justify-center bg-muted text-muted-foreground', kind === KIND.org ? 'rounded-[22%]' : 'rounded-full')} style={{ width: size, height: size }}>
      <Icon style={{ width: size * 0.55, height: size * 0.55 }} />
    </span>
  )
}

/** Something named in facts, to open it. */
export function Chip({ id, children }: { id: string; /** right of the name */ children?: ReactNode }) {
  const { doc, select } = useApp()
  const t = getThing(doc, id), kind = kindOf(t)
  return (
    <button className="flex max-w-full items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-sm hover:bg-muted-foreground/20" onClick={() => select(selectionOf(kind, id))}>
      {kind !== KIND.topic && <span className="-ml-2 flex"><MentionIcon id={id} size={20} /></span>}
      <span className="truncate">{displayName(t)}</span>
      {children}
    </button>
  )
}

/** Opens what a fact is connected with; a date: whoever's it is, a plain one in the calendar. */
function useOpen() {
  const { doc, select } = useApp()
  return (id: string) => {
    if (mediaIn(id)) return showPhoto(mediaIn(id))
    const place = factPlace(doc, id)
    if (place) return select({ kind: 'adr', facet: place.facet, parts: place.parts })
    const d = factDate(doc, id)
    if (!d) return select(selectionOf(kindOf(getThing(doc, id)), id))
    const [a, b] = d.who
    if (b) select({ kind: 'pair', a, b })
    else if (a) select(selectionOf(kindOf(getThing(doc, a)), a))
    else goDay(d.start)
  }
}
const goDay = (date: string) => {
  const { y, m, d } = parseDateParts(date)
  goCalendar({ day: toIsoDate({ y: y ?? new Date().getFullYear(), m: m ?? 1, d: d ?? 1 }) })
}

/** Words that are connected: opens whom they mean, or asks who that is. */
function Mark({ fact, link, pic, no }: { fact: Fact; link: MarkLink; pic: ReturnType<typeof usePics>; no?: number }) {
  const { doc } = useApp(), open = useOpen()
  const look = lookOf(doc, link, pic, no)
  // no real button: that would not break over two lines as the words around it do
  const mark = (onClick?: () => void) => (
    <span
      role="button"
      tabIndex={0}
      className={look.className}
      title={look.title}
      style={look.style}
      {...look.data}
      onClick={onClick}
      onKeyDown={onClick && ((e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick()))}
    >
      {link.words}
    </span>
  )
  if (isAsked(link)) return mark(() => editFact(fact.id))
  if (link.ids.length < 2) return mark(() => open(link.ids[0]))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger nativeButton={false} render={mark()} />
      <DropdownMenuContent className="w-60">
        {link.ids.map((id) => (
          <MenuItem key={id} onClick={() => open(id)}>
            <MentionIcon id={id} size={24} /> {nameOf(doc, id)}
          </MenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Words that say when: open the calendar there. */
function WhenMark({ fact, when }: { fact: Fact; when: { from: number; to: number } }) {
  const words = fact.text.slice(when.from, when.to), look = lookOfWhen(fact, words)
  const open = () => goDay(fact.start || fact.end)
  return (
    <span role="button" tabIndex={0} className={look.className} title={look.title} {...look.data} onClick={open} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open())}>
      {words}
    </span>
  )
}

/** The sentence, with everything named in it to open. */
export function FactText({ fact, numbers }: { fact: Fact; numbers?: Numbers }) {
  const { doc } = useApp()
  const pic = usePics(doc, fact.links)
  const out: ReactNode[] = []
  let pos = 0
  const marks = fact.links.filter((l) => l.words).map((l) => {
    const no = numbers?.ofLink(l), mark = <Mark key={l.at} fact={fact} link={l} pic={pic} no={no} />
    return { from: l.at, to: l.at + l.words.length, el: no && numbered(l) ? <span key={l.at} className="fact-no" data-no={no}>{mark}</span> : mark }
  })
  const when = fact.when
  if (when && !marks.some((m) => m.from < when.to && m.to > when.from)) marks.push({ ...when, el: <WhenMark key="when" fact={fact} when={when} /> })
  for (const m of marks.sort((a, b) => a.from - b.from)) {
    if (m.from < pos) continue
    out.push(fact.text.slice(pos, m.from), m.el)
    pos = m.to
  }
  return <>{[...out, fact.text.slice(pos)]}</>
}

/** Adds a fact; where it is not clear who is meant, it opens to say so. `fresh`: what was added here, it stays on top at first whatever the order. */
export function useNewFact() {
  const { doc, user } = useApp()
  const [fresh, setFresh] = useState<string[]>([])
  const add = (draft: Draft) => {
    const id = createFact(doc, user, { draft })
    setFresh((ids) => [id, ...ids])
    const fact = liveFacts(doc).find((f) => f.id === id)
    // where only somebody new is named, the suggestion below it is enough
    if (fact && isOpen(fact) && !fact.links.every((l) => l.ids.length ? !l.guess : l.name)) editFact(id)
    return id
  }
  const onTop = (facts: Fact[]) => (fresh.length ? [...fresh.flatMap((id) => facts.find((f) => f.id === id) ?? []), ...facts.filter((f) => !fresh.includes(f.id))] : facts)
  return { add, fresh, onTop }
}

const dateText = (s: string) => (s ? formatPartialDate(parseDateParts(s)) : '')
/** `on`: the pages it is shown on, which need not be named again. */
export function FactRow({ fact, on = [] }: { fact: Fact; on?: string[] }) {
  const { doc, user } = useApp(), open = useOpen()
  const reading = useFactsBeingRead((s) => s.ids.includes(fact.id))
  const editing = useFactEdit((s) => s.id === fact.id), focus = useFactEdit((s) => s.focus)
  useEffect(loadFactEditor, [])
  if (editing) return <FactEdit fact={fact} focus={focus} onClose={() => editFact('')} />
  const pages = pagesOf(fact).filter((id) => !on.includes(id))
  const suggestions = suggestionsOf(doc, fact), numbers = numbersOf(fact, suggestions)
  const firstName = (id: string) => val(getThing(doc, id), 'givenName') || whoName(doc, id)
  const loose = !fact.links.some((l) => l.words) && !fact.about.length && !pagesOf(fact).length
  return (
    <div data-fact={fact.id}>
    <div className="flex items-start gap-2 py-2 pr-2 pl-3">
      <div className="min-w-0 flex-1">
        <p className={factTextClass}>
          <FactText fact={fact} numbers={numbers} />
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {loose && (
            <button className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-800 hover:bg-amber-500/25 dark:text-amber-300" onClick={() => editFact(fact.id)}>
              <Link className="size-3" /> {tr('common.connect')}
            </button>
          )}
          {pages.map((id) => (
            <button key={id} className="flex max-w-full items-center gap-1 hover:text-foreground" onClick={() => open(id)}>
              <MentionIcon id={id} size={16} />
              <span className="truncate">{nameOf(doc, id)}</span>
            </button>
          ))}
          <time className="text-3xs tabular-nums opacity-55" dateTime={new Date(fact.at).toISOString()}>
            {fmtTime(fact.at)} · {firstName(fact.by)}
          </time>
          {fact.changed && (
            <time className="text-3xs tabular-nums opacity-55" dateTime={new Date(fact.changed.at).toISOString()}>
              {tr('common.changed-at', { at: fmtTime(fact.changed.at) })}{fact.changed.by !== fact.by && ` · ${firstName(fact.changed.by)}`}
            </time>
          )}
          {reading && <span role="status" className="animate-pulse text-3xs">{tr('factParts.reading')}</span>}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" title={tr('common.more')} aria-label={tr('common.more')}>
          <Ellipsis className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <MenuItem onClick={() => editFact(fact.id, true)}>{tr('common.edit')}</MenuItem>
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={() => softDeleteThing(doc, user, fact.id)}>
            {tr('common.delete')}
          </MenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {suggestions.map((s) => <SuggestionRow key={s.key} s={s} />)}
    </div>
  )
}

/** Who or what a suggestion is about, as in every list: picture, name, the line below; with its number in the sentence. */
function Part({ part, numbers }: { part: SuggestionPart; numbers: Numbers }) {
  const { doc } = useApp(), open = useOpen()
  const { id, name, kind } = part, no = numbers.ofPart(part), words = numbers.words(part)
  // where nothing else is known: how the sentence calls them ("Oma")
  const sub = part.sub ?? ((id && subOf(doc, id)) || (words && words !== name ? `„${words}“` : ''))
  const inside = (
    <>
      <span className="w-4.5 shrink-0 text-base">{no && <span className="fact-no" data-no={no} />}</span>
      {id ? <MentionIcon id={id} size={28} /> : <KindIcon kind={kind} size={28} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
    </>
  )
  const row = 'flex w-full items-center gap-2 py-1 text-left'
  return id ? <button className={cn(row, 'rounded-lg hover:bg-muted')} onClick={() => open(id)}>{inside}</button> : <div className={row}>{inside}</div>
}

/** What a fact would fill in elsewhere, to say yes or no to. */
export function SuggestionRow({ s, className }: { s: Suggestion; className?: string }) {
  const { doc, user, select } = useApp()
  const numbers = numbersOf(s.fact, suggestionsOf(doc, s.fact))
  const text = s.text && /^[\d-]+$/.test(s.text) ? dateText(s.text) : s.text
  return (
    <div data-suggestion={s.key} className={cn('mx-2 mb-2 rounded-xl bg-foreground/[0.05] py-1.5 pr-1.5 pl-2.5 text-sm', className)}>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1">
          <span className="text-muted-foreground">{s.label}{text && ': '}</span>
          {text && <span className="font-medium">{text}</span>}
        </p>
        <Button size="sm" variant="secondary" className="rounded-full" onClick={() => dismissSuggestion(doc, user, s)}>
          {tr('common.no')}
        </Button>
        <Button size="sm" className="rounded-full"
          onClick={() => {
            const rest = s.accept(user)
            if (rest) select({ kind: 'pair', a: rest.pair[0], b: rest.pair[1] })
          }}
        >
          {tr('common.yes')}
        </Button>
      </div>
      {s.parts.map((p, i) => (
        <div key={i}>
          {p.says && <p className="pl-15.5 text-xs text-muted-foreground">{p.says}</p>}
          <Part part={p} numbers={numbers} />
        </div>
      ))}
    </div>
  )
}
