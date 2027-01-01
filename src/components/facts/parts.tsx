import { ThingSign } from '@/components/AreaPicker'
import { tr } from '@/i18n'
import { dayText } from '@/i18n/when'
import { Building, CalendarDays, Check, Ellipsis, Image as ImageIcon, Lightbulb, Link, User, X, CircleCheck } from '@/components/icons'
import { useEffect, useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, MenuItem, DropdownMenuTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { createFact, dismissSuggestion, isOpen, liveFacts, mediaIn, pagesOf, suggestionsOf, type Draft, type Fact, type Suggestion } from '@/model/facts'
import { displayName, getThing, kindOf, val, whoName } from '@/model/ops'
import { useFactsBeingRead } from '@/model/factAi'
import { numbersOf, type Numbers } from '@/model/factNumbers'
import { isDateId } from '@/model/factDates'
import { isPlaceId } from '@/model/factPlaces'
import { hasPicture } from '@/model/media'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { KIND } from '@/model/schema'
import { MediaCrop } from '../photo/MediaView'
import { ListRow, RowLine, RowText } from '../ListRow'
import { MenuItemsFor } from '../PersonActions'
import { PlaceSign } from '../PlaceSign'
import { ThingAvatar } from '../ThingAvatar'
import { selectionOf } from '@/state/ui'
import { byline } from '../EntryFace'
import { fmtTime } from '../Fields'
import { Button } from '../ui/button'
import { editFact, FactEdit, loadFactEditor, useFactEdit } from './FactEdit'
import { goDay, openFact, useOpenLinked } from './open'
import { refOf } from '../picks'
import { factTextClass, firstLinesClass, isAsked, lookOf, lookOfWhen, nameOf, notHeld, signOf, subOf, atEndOf, usePics, wordsPad, type MarkLink } from './marks'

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
  if (kind === KIND.place && t) return <PlaceSign id={id} size={size} />
  return <KindIcon kind={kind} size={size} />
}
/** What something is, where there is no picture of it. */
export function KindIcon({ kind, size }: { kind: string; size: number }) {
  if (kind === KIND.place) return <PlaceSign size={size} />
  const Icon = kind === KIND.event ? CalendarDays : kind === KIND.task ? CircleCheck : kind === KIND.person ? User : kind === KIND.org ? Building : Lightbulb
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
    <button data-pick={id} className="flex max-w-full items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-sm hover:bg-muted-foreground/20" onClick={() => select(selectionOf(kind, id))}>
      {kind !== KIND.topic && <span className="-ml-2 flex"><MentionIcon id={id} size={20} /></span>}
      <span className="truncate">{displayName(t)}</span>
      {children}
    </button>
  )
}

/** Words that are connected: opens whom they mean, or asks who that is. */
function Mark({ fact, link, pic }: { fact: Fact; link: MarkLink; pic: ReturnType<typeof usePics> }) {
  const { doc } = useApp(), open = useOpenLinked()
  const look = lookOf(doc, link, pic)
  // no real button: that would not break over two lines as the words around it do
  const mark = (onClick?: () => void) => (
    <span
      role="button"
      tabIndex={0}
      className={look.className}
      title={look.title}
      style={look.style}
      {...look.data}
      {...(link.ids.length > 0 && refOf(doc, link.ids, true))}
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
    const sign = signOf(l, numbers?.ofLink(l)), mark = <Mark key={l.at} fact={fact} link={l} pic={pic} />
    return { from: l.at, to: l.at + l.words.length, el: sign ? <span key={l.at} className="fact-no" data-no={sign}>{mark}</span> : mark }
  })
  const when = fact.when
  if (when && !marks.some((m) => m.from < when.to && m.to > when.from)) marks.push({ ...when, el: <WhenMark key="when" fact={fact} when={when} /> })
  for (const m of marks.sort((a, b) => a.from - b.from)) {
    if (m.from < pos) continue
    out.push(fact.text.slice(pos, m.from), m.el)
    pos = m.to
  }
  // empty lines would only take the room of others
  return <>{[...out, fact.text.slice(pos)].map((x) => (typeof x === 'string' ? x.replace(/\n\s*\n/g, '\n') : x))}</>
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

/** `on`: the pages it is shown on, which need not be named again. `aside`: its columns in a wide list, which then say when it is from. */
export function FactRow({ fact, on = [], aside }: { fact: Fact; on?: string[]; aside?: ReactNode }) {
  const { doc, user } = useApp()
  const reading = useFactsBeingRead((s) => s.ids.includes(fact.id))
  const editing = useFactEdit((s) => s.id === fact.id), focus = useFactEdit((s) => s.focus)
  useEffect(loadFactEditor, [])
  if (editing) return <FactEdit fact={fact} focus={focus} aside={aside} onClose={() => editFact('')} />
  const pages = pagesOf(fact).filter((id) => !on.includes(id)).map((id) => nameOf(doc, id))
  const suggestions = suggestionsOf(doc, fact), numbers = numbersOf(fact, suggestions)
  const by = val(getThing(doc, fact.by), 'givenName') || whoName(doc, fact.by)
  const loose = !fact.links.some((l) => l.words) && !fact.about.length && !pagesOf(fact).length
  return (
    <div data-fact={fact.id} data-pick={fact.id} className="[&:not([data-fact-line]_*)]:hover:bg-muted/50">
    <div className={cn('flex items-start gap-3 pr-2 pl-(--fact-l,0.75rem)', wordsPad)}>
      {/* no real button, as there are some in it; what it opens stands in the menu too */}
      <div
        className="min-w-0 flex-1 cursor-pointer"
        onClick={(e) => {
          const at = e.target as Element
          // not what is named in it, nor a menu that opened out of it
          if (e.currentTarget.contains(at) && !at.closest('button,[role=button]')) openFact(doc, user, fact)
        }}
      >
        <p className={cn(factTextClass, firstLinesClass, 'w-fit')}>
          <FactText fact={fact} numbers={numbers} />
        </p>
        {loose && (
          <button className="my-1 flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-500/25 dark:text-amber-300" onClick={() => editFact(fact.id)}>
            <Link className="size-3" /> {tr('common.connect')}
          </button>
        )}
        <time className="block truncate text-xs text-muted-foreground" dateTime={new Date(fact.at).toISOString()} title={[fmtTime(fact.at), fact.changed && tr('common.changed-at', { at: fmtTime(fact.changed.at) })].filter(Boolean).join(' · ')}>
          {aside ? (
            <>
              <span className="@min-[44rem]/grid:hidden">{byline(...pages, dayText(fact.at), by)}</span>
              <span className="hidden @min-[44rem]/grid:inline">{byline(...pages, by)}</span>
            </>
          ) : (
            byline(...pages, dayText(fact.at), by)
          )}
          {reading && <span role="status" className="ml-2 animate-pulse">{tr('factParts.reading')}</span>}
        </time>
      </div>
      {aside}
      <span className={atEndOf(aside)}>
        <ThingSign thing={fact.t} />
        <DropdownMenu>
          <DropdownMenuTrigger className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted', notHeld)} title={tr('common.more')} aria-label={tr('common.more')}>
            <Ellipsis className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 pointer-coarse:w-72">
            <MenuItemsFor ids={[fact.id]} />
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
    {suggestions.length > 0 && <div className="max-w-2xl space-y-1.5 pr-2 pb-2.5 pl-(--fact-l,0.75rem)">{suggestions.map((s) => <SuggestionRow key={s.key} s={s} numbers={numbers} />)}</div>}
    </div>
  )
}

/** Something a fact would add, to say yes or no to: its number in the sentence, who or what it is about, and the two answers. */
export function SuggestionRow({ s, numbers = numbersOf(s.fact, [s]) }: { s: Suggestion; numbers?: Numbers }) {
  const { doc, user, select } = useApp(), open = useOpenLinked()
  const { id, name, kind } = s.it, no = numbers.of(s), words = numbers.words(s)
  // where nothing else is known: how the sentence calls them ("Oma")
  const sub = (id && subOf(doc, id)) || (id && words && words !== name && !s.note.includes(words) ? tr('common.quoted', { x: words }) : '')
  const answer = 'size-9 rounded-full p-0 @md:w-auto @md:px-4'
  return (
    <div data-suggestion={s.key} className="@container">
      <div className="flex items-center gap-2">
        {no && <span className="fact-no text-base md:text-sm" data-no={no} />}
        <ListRow className={cn('min-w-0 flex-1 rounded-xl bg-foreground/[0.06] px-2.5', id ? 'hover:bg-foreground/10' : 'hover:bg-foreground/[0.06]')} disabled={!id} onClick={() => id && open(id)}>
          {id ? <MentionIcon id={id} size={36} /> : <KindIcon kind={kind} size={36} />}
          <RowText wrap title={name}>
            <RowLine wrap>{s.note}</RowLine>
            {sub && <RowLine wrap>{sub}</RowLine>}
          </RowText>
        </ListRow>
        <Button variant="secondary" className={answer} title={tr('common.no')} aria-label={tr('common.no')} onClick={() => dismissSuggestion(doc, user, s)}>
          <X className="size-4 @md:hidden" />
          <span className="hidden @md:inline">{tr('common.no')}</span>
        </Button>
        <Button
          className={answer}
          title={tr('common.yes')}
          aria-label={tr('common.yes')}
          onClick={() => {
            const rest = s.accept(user)
            if (rest) select({ kind: 'pair', a: rest.pair[0], b: rest.pair[1] })
          }}
        >
          <Check className="size-4 @md:hidden" />
          <span className="hidden @md:inline">{tr('common.yes')}</span>
        </Button>
      </div>
    </div>
  )
}
