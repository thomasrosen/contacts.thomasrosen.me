import { areaOfEntry } from '@/model/areas/route'
import { tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { ChevronLeft, ExternalLink, FileUp, Lightbulb, Pencil, Plus, Quote, Search, Trash } from '@/components/icons'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { useApp, type Selection } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { thingRank } from '@/model/fuzzy'
import { likelyPeople } from '@/model/matters'
import { displayName, getThing, kindOf, liveThings, resolveWho, thingIdOf, val } from '@/model/ops'
import { KIND, type YThing } from '@/model/schema'
import { docTitle, findValue } from '@/model/documents'
import { liveFacts, type Fact } from '@/model/facts'
import { addToken, EMPTY_FILTER } from '@/model/filter'
import { docKind, isDocument, isPicture, type Media } from '@/model/media'
import { searchMedia } from '@/model/mediaFilter'
import { library, mediaOf, useMediaVersion, want } from '@/model/mediaStore'
import { fold } from '@/model/text'
import { addSource, changeSource, editSource, looseSources, pageUrl, removeSource, sourcesOf, tidySource, urlText, type NewSource, type Source, type SourceCopy } from '@/model/sources'
import { stampSeconds } from '@/model/writtenText'
import { useUi } from '@/state/ui'
import { chooseFiles } from './chooseFiles'
import { addFiles } from './pickPhotos'
import { DocThumb } from './doc/DocThumb'
import { timeText } from './doc/format'
import { useReadOnly } from './Grouped'
import { showPhoto } from './photo/open'
import { ThingAvatar } from './ThingAvatar'
import { HelpFoot } from './Help'

/*
 * Where a statement comes from. `of` is its entry (a prop, or a whole thing), `value` what it says:
 * the spot in a document is found with it. Chips for a page of its own (`Sources`), and a small
 * mark at the end of a row (`SourceMark`, part of the info button of every field). Its window shows
 * them in full and changes them, also on a page that is only looked at.
 */

type Entry = Y.Map<unknown>
/** The text of the fact a source is, '' for any other. */
const factText = (doc: Y.Doc, s: Source) => (s.fact ? (liveFacts(doc).find((f) => f.id === s.fact)?.text ?? tr('sources.deleted-fact')) : '')
/** Who said it, as they are there now ('': nobody, or not to be seen here). */
const personOf = (doc: Y.Doc, s: NewSource) => {
  const id = s.person ? resolveWho(doc, s.person) : ''
  return id && liveThings(doc, KIND.person).some(([x]) => x === id) ? id : ''
}
const personText = (doc: Y.Doc, s: NewSource) => (s.person ? (personOf(doc, s) ? displayName(getThing(doc, personOf(doc, s))) : tr('common.unknown-person')) : '')
/** Shows a fact in the list of all, on its own. */
export function openFact(text: string) {
  const u = useUi.getState()
  u.set({ factShow: 'all' })
  u.go({ view: 'facts', filter: addToken(EMPTY_FILTER, { k: 'text', id: text }) })
}
const canOpen = (doc: Y.Doc, s: Source) => !!s.url || !!personOf(doc, s) || (s.fact ? liveFacts(doc).some((f) => f.id === s.fact) : !!s.media && !!mediaOf(s.media))
function openSource(doc: Y.Doc, s: Source, select: (s: Selection) => void) {
  if (s.url) return void (pageUrl(s.url) && window.open(pageUrl(s.url), '_blank', 'noopener'))
  if (s.fact) return openFact(factText(doc, s))
  const m = s.media ? mediaOf(s.media) : undefined, who = personOf(doc, s)
  if (!m) return void (who && select({ kind: 'things', ids: [who] }))
  useUi.getState().set({ docSpot: { media: m.id, words: s.words, ...s.at }, docPick: null })
  showPhoto(m.id, { list: [m.id] })
}
/** What a source without a file is called. */
const nameOf = (doc: Y.Doc, s: Source) => factText(doc, s) || personText(doc, s) || s.text || (s.url && urlText(s.url)) || tr('sources.deleted-document')
const linkText = (s: Source) => s.url && s.text && urlText(s.url)
const spotText = (s: Source) => [s.at?.page && tr('sources.page', { page: s.at.page }), s.at?.start !== undefined && timeText(s.at.start), s.words && tr('common.quoted', { x: s.words })].filter(Boolean).join(' · ')

/** What kind of source it is: the file itself, small, or a sign. */
function Sign({ s, m }: { s: NewSource; m?: Media }) {
  const { doc } = useApp()
  if (m) return <DocThumb m={m} className="size-8 shrink-0 rounded-md" />
  if (s.person) return <ThingAvatar thing={getThing(doc, personOf(doc, s))} size={32} mark={false} />
  const Icon = s.fact ? Lightbulb : s.url ? ExternalLink : Quote
  return <Icon className="mx-1.5 size-5 shrink-0 text-muted-foreground" />
}

/** A source in the list; `copies`: where it stands, `under`: what it says there. */
type Item = { s: Source; copies: SourceCopy[]; under?: string }
/** A field sources are added to, and what it says. */
type Target = { y: Entry; value: string }
const itemsOf = (y: Entry): Item[] => sourcesOf(y).map((s) => ({ s, copies: [{ y, id: s.id }] }))
const wrapped = 'block wrap-anywhere whitespace-pre-wrap'

function Row({ item: { s, under }, onEdit, onDone }: { item: Item; onEdit: () => void; onDone: () => void }) {
  const { doc, select } = useApp()
  const m = s.media ? mediaOf(s.media) : undefined
  const more = [(m || s.fact || s.person) && s.text, linkText(s), spotText(s)]
  return (
    <div className="flex items-start gap-1 rounded-lg hover:bg-muted/60">
      <button
        className="flex min-w-0 flex-1 items-start gap-2.5 px-2 py-1.5 text-left"
        onClick={() => {
          if (!canOpen(doc, s)) return onEdit()
          openSource(doc, s, select)
          onDone()
        }}
      >
        <Sign s={s} m={m} />
        <span className="min-w-0 flex-1">
          <span className={cn(wrapped, 'text-sm')}>{m ? docTitle(m) : nameOf(doc, s)}</span>
          {[under, ...more].filter(Boolean).map((line, i) => (
            <span key={i} className={cn(wrapped, 'text-xs text-muted-foreground')}>{line}</span>
          ))}
        </span>
      </button>
      <IconButton title={tr('sources.edit')} onClick={onEdit}>
        <Pencil className="size-4" />
      </IconButton>
    </div>
  )
}

const rowClass = 'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted/60'
/** Whom an entry is about: the person it is a field of, or the two that are connected. They often said it themselves. */
function peopleOf(y: Entry): string[] {
  const t = (kindOf(y as YThing) ? y : y.parent?.parent) as YThing | undefined
  return kindOf(t) === KIND.link ? [val(t!, 'from'), val(t!, 'to')] : [thingIdOf(t) ?? '']
}
/** Who probably said it, or who is looked for. */
function findPeople(doc: Y.Doc, user: string, q: string, of: Entry[]): string[] {
  const me = resolveWho(doc, user), people = new Map(liveThings(doc, KIND.person))
  const likely = [...new Set([...of.flatMap(peopleOf).map((id) => resolveWho(doc, id)), ...likelyPeople(doc, me, people.size)])].filter((id) => people.has(id))
  if (!q.trim()) return likely.slice(0, 3)
  const place = new Map(likely.map((id, i) => [id, i]))
  return [...people]
    .flatMap(([id, t]) => {
      const rank = thingRank(t, q)
      return rank === null ? [] : [{ id, rank, place: place.get(id) ?? Infinity }]
    })
    .sort((a, b) => a.rank - b.rank || (a.place === b.place ? 0 : a.place - b.place))
    .slice(0, 5)
    .map((x) => x.id)
}
/** Looks for a source: somebody, a file that is there, a new one, a fact, a web page, or own words. */
function Finder({ value, taken, several, of, onPick }: { value: string; /** those that are there already */ taken: Source[]; /** more than one file at once */ several?: boolean; /** the entries it is a source of: a file that is uploaded here lies where they are */ of: Entry[]; onPick: (s: NewSource[]) => void }) {
  const { doc, user } = useApp()
  const [q, setQ] = useState('')
  const version = useMediaVersion()
  if (q.trim().length > 2) want({ words: [q.trim()] }, 'source')
  const found = useMemo(() => {
    const all = q.trim() ? searchMedia(doc, library().live, q) : library().live.filter(isDocument)
    // those that say it come first
    const says = new Map(all.slice(0, 60).map((m) => [m.id, value && !isPicture(m) ? !!findValue(m.id, value) : false]))
    return all.toSorted((a, b) => Number(says.get(b.id) ?? false) - Number(says.get(a.id) ?? false)).slice(0, 5).map((m) => ({ m, says: says.get(m.id) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, q, version, value])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const people = useMemo(() => findPeople(doc, user, q, of), [doc, user, q])
  // facts that say it, or that are looked for
  const words = fold(q.trim() || value), facts: Fact[] = words.length > 2 ? liveFacts(doc).filter((f) => fold(f.text).includes(words)).slice(0, 3) : []
  const url = pageUrl(q), own: NewSource = url ? { url } : { text: q.trim() }
  return (
    <>
      <label className="flex h-9 shrink-0 items-center gap-2 rounded-lg bg-muted/60 px-2.5">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input className="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm" placeholder={tr('sources.find')} aria-label={tr('sources.find')} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {people.filter((id) => !taken.some((s) => personOf(doc, s) === id)).map((id) => (
        <button key={id} className={rowClass} onClick={() => onPick([{ person: id }])}>
          <Sign s={{ person: id }} /> <span className={cn(wrapped, 'min-w-0 flex-1')}>{displayName(getThing(doc, id))}</span>
        </button>
      ))}
      {found.filter(({ m }) => !taken.some((s) => s.media === m.id)).map(({ m, says }) => (
        <button key={m.id} className={rowClass} onClick={() => onPick([{ media: m.id }])}>
          <Sign s={{ media: m.id }} m={m} />
          <span className="min-w-0 flex-1">
            <span className={wrapped}>{docTitle(m)}</span>
            {says && <span className={cn(wrapped, 'text-xs text-muted-foreground')}>{tr('common.quoted', { x: findValue(m.id, value)?.words ?? '' })}</span>}
          </span>
        </button>
      ))}
      {facts.filter((f) => !taken.some((s) => s.fact === f.id)).map((f) => (
        <button key={f.id} className={rowClass} onClick={() => onPick([{ fact: f.id }])}>
          <Sign s={{ fact: f.id }} /> <span className={cn(wrapped, 'min-w-0 flex-1')}>{f.text}</span>
        </button>
      ))}
      {q.trim() && (
        <button className={rowClass} onClick={() => onPick([own])}>
          <Sign s={own} /> <span className={cn(wrapped, 'min-w-0 flex-1')}>{url ? urlText(url) : tr('common.quoted', { x: q.trim() })}</span>
        </button>
      )}
      <button
        className={rowClass}
        onClick={() =>
          void chooseFiles({ many: !!several })
            .then((files) => addFiles(files, user, [], [...new Set(of.flatMap((y) => areaOfEntry(y) ?? []))]))
            .then((ids) => ids.length && onPick(ids.map((id) => ({ media: id }))))
        }
      >
        <FileUp className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> {tr('sources.upload-file')}
      </button>
    </>
  )
}
/** A file with the spot in it that says the value, if it is found. */
const withSpot = (s: NewSource, value: string): NewSource => ({ ...s, ...(s.media && value ? findValue(s.media, value) : null) })

const Labelled = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <label className={cn('grid gap-1', className)}>
    <span className="px-1 text-xs text-muted-foreground">{label}</span>
    {children}
  </label>
)

/** One source with all there is to it. What was typed is also kept when the window is closed; only „Abbrechen“ drops it. */
function SourceForm({ item, value, onBack, onDone }: { item: Item; value: string; onBack: () => void; onDone: () => void }) {
  const { doc, select } = useApp()
  const [was] = useState(item.s), [base, setBase] = useState<NewSource>(was), [draft, setDraft] = useState<NewSource>(was), [finding, setFinding] = useState(false)
  const [link, setLink] = useState(was.url ?? ''), [page, setPage] = useState(String(was.at?.page ?? '')), [time, setTime] = useState(was.at?.start === undefined ? '' : timeText(was.at.start))
  const m = draft.media ? mediaOf(draft.media) : undefined, kind = m && docKind(m)
  const url = draft.url === undefined ? undefined : link === draft.url ? link : pageUrl(link)
  const badLink = draft.url !== undefined && !url
  const badPage = !!page.trim() && !/^[1-9]\d{0,4}$/.test(page.trim())
  const seconds = draft.at?.start !== undefined && time === timeText(draft.at.start) ? draft.at.start : stampSeconds(time), badTime = !!time.trim() && seconds === undefined
  const bad = badLink || badPage || badTime || !(draft.media || draft.fact || draft.person || url || draft.text?.trim())
  const save = () => {
    if (!bad) editSource(doc, item.copies, was, tidySource({ ...draft, url, at: { ...draft.at, page: Number(page) || undefined, start: time.trim() ? seconds : undefined } }, base))
  }
  const latest = useRef(save), closed = useRef(false)
  useEffect(() => {
    latest.current = save
  })
  useEffect(() => () => void (closed.current || latest.current()), [])
  /** Goes without keeping what was typed: dropped, or kept already. */
  const close = (then: () => void) => {
    closed.current = true
    then()
  }
  const set = (change: Partial<NewSource>) => setDraft((d) => ({ ...d, ...change }))
  const pick = ([s]: NewSource[]) => {
    const next = withSpot(s, value)
    setBase(next)
    setDraft(next)
    setLink(next.url ?? '')
    setPage(String(next.at?.page ?? ''))
    setTime(next.at?.start === undefined ? '' : timeText(next.at.start))
    setFinding(false)
  }
  if (finding)
    return (
      <>
        <button className={rowClass} onClick={() => setFinding(false)}>
          <ChevronLeft className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> {tr('common.back')}
        </button>
        <Finder value={value} taken={[]} of={item.copies.map((c) => c.y)} onPick={pick} />
      </>
    )
  const box = 'min-h-9 resize-none bg-muted/60'
  const hasPage = kind === 'pdf' || !!was.at?.page, hasTime = kind === 'audio' || kind === 'video' || was.at?.start !== undefined
  return (
    <form
      className="grid grid-cols-[minmax(0,1fr)] gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        save()
        close(onBack)
      }}
    >
      <div className="flex items-center gap-2.5 px-1 pt-1">
        <Sign s={draft} m={m} />
        <span className={cn(wrapped, 'min-w-0 flex-1 text-sm font-medium')}>{m ? docTitle(m) : draft.fact || draft.person || draft.media ? nameOf(doc, { ...was, ...draft }) : draft.url !== undefined ? tr('sources.web-page') : tr('sources.own-text')}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => setFinding(true)}>
          {tr('sources.replace')}
        </Button>
      </div>
      {draft.url !== undefined && (
        <Labelled label={tr('common.link')}>
          {/* wraps, but has no lines of its own */}
          <Textarea className={cn(box, 'wrap-anywhere')} inputMode="url" autoCapitalize="off" autoCorrect="off" aria-invalid={badLink} value={link} onChange={(e) => setLink(e.target.value.replace(/\s+/g, ''))} />
        </Labelled>
      )}
      <Labelled label={draft.url !== undefined ? tr('common.title') : tr('common.text')}>
        <Textarea className={box} value={draft.text ?? ''} onChange={(e) => set({ text: e.target.value })} />
      </Labelled>
      {(draft.media || draft.person || draft.url !== undefined || was.words) && (
        <Labelled label={tr('sources.words')}>
          <Textarea className={box} value={draft.words ?? ''} onChange={(e) => set({ words: e.target.value })} />
        </Labelled>
      )}
      {(hasPage || hasTime) && (
        <div className="flex gap-2.5">
          {hasPage && (
            <Labelled className="flex-1" label={tr('sources.page-number')}>
              <Input className={box} inputMode="numeric" aria-invalid={badPage} value={page} onChange={(e) => setPage(e.target.value)} />
            </Labelled>
          )}
          {hasTime && (
            <Labelled className="flex-1" label={tr('sources.time')}>
              <Input className={box} placeholder="1:12" aria-invalid={badTime} value={time} onChange={(e) => setTime(e.target.value)} />
            </Labelled>
          )}
        </div>
      )}
      {m && ['pdf', 'text', 'file', 'audio'].includes(kind!) && (
        <button
          type="button"
          className={rowClass}
          onClick={() => {
            save()
            const now = { ...was, ...draft }
            close(onDone)
            openSource(doc, now, select)
            useUi.getState().set({ docPick: { done: (spot) => item.copies.forEach((c) => changeSource(doc, c.y, c.id, spot)) } })
          }}
        >
          <Quote className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> {tr('common.mark-spot')}
        </button>
      )}
      <div className="flex items-center gap-1.5">
        <IconButton
          className="mr-auto hover:text-destructive"
          title={tr('sources.remove')}
          onClick={() => {
            doc.transact(() => item.copies.forEach((c) => removeSource(doc, c.y, c.id)))
            close(onBack)
          }}
        >
          <Trash className="size-4" />
        </IconButton>
        <Button type="button" variant="ghost" size="sm" onClick={() => close(onBack)}>
          {tr('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={bad}>
          {tr('common.done')}
        </Button>
      </div>
    </form>
  )
}

/** The sources there are, changing them, and adding one to `to`. */
function Panel({ items, to, onDone }: { items: Item[]; to: Target[]; onDone: () => void }) {
  const { doc, user } = useApp()
  const [editing, setEditing] = useState(''), [adding, setAdding] = useState(!items.length)
  const value = to.length === 1 ? to[0].value : '', open = items.find((i) => i.s.id === editing)
  if (open) return <SourceForm key={editing} item={open} value={value} onBack={() => setEditing('')} onDone={onDone} />
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
      {items.map((i) => (
        <Row key={i.s.id} item={i} onEdit={() => setEditing(i.s.id)} onDone={onDone} />
      ))}
      {to.length > 0 &&
        (adding ? (
          <Finder
            several
            of={to.map((t) => t.y)}
            value={value}
            taken={items.map((i) => i.s)}
            onPick={(all) => {
              doc.transact(() => all.forEach((s) => to.forEach((t) => addSource(doc, user, t.y, withSpot(s, t.value)))))
              setAdding(false)
            }}
          />
        ) : (
          <button className={rowClass} onClick={() => setAdding(true)}>
            <Plus className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> {tr('sources.add')}
          </button>
        ))}
    </div>
  )
}

function SourcePopover({ panel, className, children }: { panel: (close: () => void) => React.ReactNode; className: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={className} title={tr('sources.title')} aria-label={tr('sources.title')} onClick={(e) => e.stopPropagation()}>
        {children}
      </PopoverTrigger>
      <PopoverContent className="w-80 gap-0 p-0" align="end">
        <div className="min-h-0 overflow-y-auto p-2">{panel(() => setOpen(false))}</div>
        <HelpFoot id="sources" />
      </PopoverContent>
    </Popover>
  )
}

const mark = 'flex h-5 shrink-0 items-center gap-0.5 rounded-full text-2xs font-medium tabular-nums', marked = 'bg-primary/10 px-1.5 text-primary'
/** At the end of a row: how many sources it has; nothing when it is only looked at and has none. */
export function SourceMark({ of, value = '', className }: { of: Entry | undefined; value?: string; className?: string }) {
  const read = useReadOnly()
  const n = sourcesOf(of).length
  if (!of || (read && !n)) return null
  return (
    <SourcePopover panel={(close) => <Panel items={itemsOf(of)} to={[{ y: of, value }]} onDone={close} />} className={cn(mark, n ? marked : 'text-muted-foreground/40 hover:text-muted-foreground', className)}>
      <Quote className="size-3" />
      {n > 0 && n}
    </SourcePopover>
  )
}

/**
 * Beside the name on top of a page, where its fields are not rows of their own: their sources, and
 * those that were given for the whole person. While editing only these, the fields show theirs.
 */
export function NameSources({ thing, fields }: { thing: Entry; fields: [label: string, prop: Entry][] }) {
  const read = useReadOnly(), found = new Map<string, Item & { says: string[] }>(), shown = read ? fields : []
  for (const [label, y] of shown)
    for (const s of sourcesOf(y)) {
      const key = JSON.stringify([s.media, s.fact, s.person, s.url, s.text]), known = found.get(key), copy = { y, id: s.id }
      if (known) {
        known.says.push(label)
        known.copies.push(copy)
      } else found.set(key, { s, copies: [copy], says: [label] })
    }
  const items: Item[] = [...[...found.values()].map(({ says, ...i }) => ({ ...i, under: [...new Set(says)].join(', ') })), ...looseSources(thing).map((s) => ({ s, copies: [{ y: thing, id: s.id }], under: tr('sources.whole') }))]
  if (!items.length) return null
  return (
    <SourcePopover panel={(close) => <Panel items={items} to={shown.map(([, y]) => ({ y, value: String(y.get('value') ?? '') }))} onDone={close} />} className={cn(mark, marked, 'ml-2 inline-flex align-middle tracking-normal')}>
      <Quote className="size-3" />
      {items.length}
    </SourcePopover>
  )
}

/** All sources as chips, for a page that has room for them. */
export function Sources({ of, value = '', className }: { of: Entry | undefined; value?: string; className?: string }) {
  const { doc, select } = useApp()
  useDocVersion(doc, { throttleMs: 300 })
  useMediaVersion()
  const list = sourcesOf(of)
  if (!of) return null
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {list.length > 0 && <span className="text-xs font-medium text-muted-foreground">{tr('sources.title')}</span>}
      {list.map((s) => {
        const m = s.media ? mediaOf(s.media) : undefined
        return (
          <button key={s.id} disabled={!canOpen(doc, s)} className="flex h-7 max-w-56 items-center gap-1.5 rounded-full bg-foreground/[0.06] pr-2.5 pl-1.5 text-xs font-medium enabled:hover:bg-foreground/10" title={[s.person && s.text, linkText(s), spotText(s)].filter(Boolean).join(' · ') || undefined} onClick={() => openSource(doc, s, select)}>
            {m ? <DocThumb m={m} className="size-4.5 shrink-0 rounded" /> : s.fact ? <Lightbulb className="size-3.5 shrink-0" /> : s.person ? <ThingAvatar thing={getThing(doc, personOf(doc, s))} size={18} mark={false} /> : s.url ? <ExternalLink className="size-3.5 shrink-0" /> : <Quote className="size-3.5 shrink-0" />}
            <span className="truncate">{m ? docTitle(m) : nameOf(doc, s)}</span>
          </button>
        )
      })}
      <SourcePopover panel={(close) => <Panel items={itemsOf(of)} to={[{ y: of, value }]} onDone={close} />} className="flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-muted-foreground hover:bg-foreground/[0.06]">
        <Quote className="size-3.5" /> {!list.length && tr('sources.add')}
      </SourcePopover>
    </div>
  )
}
