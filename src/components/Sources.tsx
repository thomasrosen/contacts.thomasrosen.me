import { tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { ExternalLink, FileUp, Lightbulb, Quote, Search, Trash } from '@/components/icons'
import { useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { docTitle, findValue } from '@/model/documents'
import { liveFacts, type Fact } from '@/model/facts'
import { addToken, EMPTY_FILTER } from '@/model/filter'
import { docKind, isDocument, isPicture, type Media } from '@/model/media'
import { searchMedia } from '@/model/mediaFilter'
import { library, mediaOf, useMediaVersion, want } from '@/model/mediaStore'
import { fold } from '@/model/text'
import { addSource, changeSource, looseSources, pageUrl, removeSource, sourcesOf, urlText, type Source } from '@/model/sources'
import { useUi } from '@/state/ui'
import { addDocuments, pickFiles } from './doc/add'
import { DocThumb } from './doc/DocThumb'
import { timeText } from './doc/format'
import { useReadOnly } from './Grouped'
import { showPhoto } from './photo/open'

/*
 * Where a statement comes from. `of` is its entry (a prop, or a whole thing), `value` what it says:
 * the spot in a document is found with it. Chips for a page of its own (`Sources`), and a small
 * mark at the end of a row (`SourceMark`, part of the info button of every field).
 */

type Entry = Y.Map<unknown>
/** The text of the fact a source is, '' for any other. */
const factText = (doc: Y.Doc, s: Source) => (s.fact ? (liveFacts(doc).find((f) => f.id === s.fact)?.text ?? tr('sources.deleted-fact')) : '')
/** Shows a fact in the list of all, on its own. */
function openFact(text: string) {
  const u = useUi.getState()
  u.set({ factShow: 'all' })
  u.go({ view: 'facts', filter: addToken(EMPTY_FILTER, { k: 'text', id: text }) })
}
const canOpen = (doc: Y.Doc, s: Source) => !!s.url || (s.fact ? liveFacts(doc).some((f) => f.id === s.fact) : !!s.media && !!mediaOf(s.media))
export function openSource(doc: Y.Doc, s: Source) {
  if (s.url) return void (pageUrl(s.url) && window.open(pageUrl(s.url), '_blank', 'noopener'))
  if (s.fact) return openFact(factText(doc, s))
  const m = s.media ? mediaOf(s.media) : undefined
  if (!m) return
  useUi.getState().set({ docSpot: { media: m.id, words: s.words, ...s.at }, docPick: null })
  showPhoto(m.id, { list: [m.id] })
}
/** What a source without a file is called. */
const nameOf = (doc: Y.Doc, s: Source) => factText(doc, s) || s.text || (s.url && urlText(s.url)) || tr('sources.deleted-document')
const spotText = (s: Source) => [s.url && s.text && urlText(s.url), s.at?.page && tr('sources.page', { page: s.at.page }), s.at?.start !== undefined && timeText(s.at.start), s.words && `„${s.words}“`].filter(Boolean).join(' · ')

function Row({ s, y, under, onDone }: { s: Source; y: Entry; /** what it says */ under?: string; onDone: () => void }) {
  const { doc } = useApp()
  const read = useReadOnly()
  const m = s.media ? mediaOf(s.media) : undefined
  const canMark = m && !read && ['pdf', 'text', 'file', 'audio'].includes(docKind(m))
  return (
    <div className="group/source flex items-center gap-1 rounded-lg hover:bg-muted/60">
      <button
        className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left"
        disabled={!canOpen(doc, s)}
        onClick={() => {
          openSource(doc, s)
          onDone()
        }}
      >
        {m ? <DocThumb m={m} className="size-8 shrink-0 rounded-md" /> : s.fact ? <Lightbulb className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> : s.url ? <ExternalLink className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> : <Quote className="mx-1.5 size-5 shrink-0 text-muted-foreground" />}
        <span className="min-w-0">
          <span className={cn('block text-sm', m ? 'truncate' : 'break-words whitespace-pre-wrap')}>{m ? docTitle(m) : nameOf(doc, s)}</span>
          {under && <span className="block truncate text-xs text-muted-foreground">{under}</span>}
          {(m || s.url) && spotText(s) && <span className="block truncate text-xs text-muted-foreground">{spotText(s)}</span>}
        </span>
      </button>
      {canMark && (
        <button
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10"
          title={tr('common.mark-spot')}
          aria-label={tr('common.mark-spot')}
          onClick={() => {
            openSource(doc, s)
            useUi.getState().set({ docPick: { done: (spot) => changeSource(doc, y, s.id, spot) } })
            onDone()
          }}
        >
          <Quote className="size-4" />
        </button>
      )}
      {!read && (
        <IconButton className="hover:text-destructive" title={tr('sources.remove')} onClick={() => removeSource(doc, y, s.id)}>
          <Trash className="size-4" />
        </IconButton>
      )}
    </div>
  )
}

/** The sources there are, and adding one: a file that is there, a new one, a web page, or own words. */
function Panel({ y, value, onDone }: { y: Entry; value: string; onDone: () => void }) {
  const { doc, user } = useApp()
  const read = useReadOnly()
  const [q, setQ] = useState('')
  const version = useMediaVersion()
  const list = sourcesOf(y)
  if (q.trim().length > 2) want({ words: [q.trim()] }, 'source')
  const found = useMemo(() => {
    if (read) return []
    const all = q.trim() ? searchMedia(doc, library().live, q) : library().live.filter(isDocument)
    // those that say it come first
    const says = new Map(all.slice(0, 60).map((m) => [m.id, value && !isPicture(m) ? !!findValue(m.id, value) : false]))
    return all.toSorted((a, b) => Number(says.get(b.id) ?? false) - Number(says.get(a.id) ?? false)).slice(0, 5).map((m) => ({ m, says: says.get(m.id) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, q, version, value, read])
  // facts that say it, or that are looked for
  const words = fold(q.trim() || value), facts: Fact[] = !read && words.length > 2 ? liveFacts(doc).filter((f) => fold(f.text).includes(words)).slice(0, 3) : []
  const url = pageUrl(q)
  const add = (m: Pick<Media, 'id'>) => addSource(doc, user, y, { media: m.id, ...(value ? findValue(m.id, value) : null) })
  const row = 'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted/60'
  return (
    <div className="grid gap-0.5">
      {list.map((s) => (
        <Row key={s.id} s={s} y={y} onDone={onDone} />
      ))}
      {!read && (
        <>
          <label className={cn('flex h-9 items-center gap-2 rounded-lg bg-muted/60 px-2.5', list.length > 0 && 'mt-1.5')}>
            <Search className="size-4 text-muted-foreground" />
            <input className="min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder={tr('sources.add')} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          {found.filter(({ m }) => !list.some((s) => s.media === m.id)).map(({ m, says }) => (
            <button key={m.id} className={row} onClick={() => add(m)}>
              <DocThumb m={m} className="size-8 shrink-0 rounded-md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{docTitle(m)}</span>
                {says && <span className="block truncate text-xs text-muted-foreground">„{findValue(m.id, value)?.words}“</span>}
              </span>
            </button>
          ))}
          {facts.filter((f) => !list.some((s) => s.fact === f.id)).map((f) => (
            <button key={f.id} className={row} onClick={() => addSource(doc, user, y, { fact: f.id })}>
              <Lightbulb className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> <span className="min-w-0 flex-1 truncate">{f.text}</span>
            </button>
          ))}
          {q.trim() && (
            <button
              className={row}
              onClick={() => {
                addSource(doc, user, y, url ? { url } : { text: q.trim() })
                setQ('')
              }}
            >
              {url ? <ExternalLink className="mx-1.5 size-5 shrink-0 text-muted-foreground" /> : <Quote className="mx-1.5 size-5 shrink-0 text-muted-foreground" />} <span className="min-w-0 truncate">{url ? urlText(url) : `„${q.trim()}“`}</span>
            </button>
          )}
          <button className={row} onClick={() => void pickFiles().then((files) => addDocuments(files, user)).then((ids) => ids.forEach((id) => add({ id })))}>
            <FileUp className="mx-1.5 size-5 text-muted-foreground" /> {tr('sources.upload-file')}
          </button>
        </>
      )}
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
      <PopoverContent className="w-80 p-2" align="end">
        {panel(() => setOpen(false))}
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
    <SourcePopover panel={(close) => <Panel y={of} value={value} onDone={close} />} className={cn(mark, n ? marked : 'text-muted-foreground/40 hover:text-muted-foreground', className)}>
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
  const read = useReadOnly(), found = new Map<string, { s: Source; y: Entry; says: string[] }>()
  for (const [label, y] of read ? fields : [])
    for (const s of sourcesOf(y)) {
      const key = JSON.stringify([s.media, s.fact, s.url, s.text]), known = found.get(key)
      if (known) known.says.push(label)
      else found.set(key, { s, y, says: [label] })
    }
  const all = [...found.values(), ...looseSources(thing).map((s) => ({ s, y: thing, says: [tr('sources.whole')] }))]
  if (!all.length) return null
  const list = (close: () => void) => all.map(({ s, y, says }) => <Row key={s.id} s={s} y={y} under={[...new Set(says)].join(', ')} onDone={close} />)
  return (
    <SourcePopover panel={list} className={cn(mark, marked, 'ml-2 inline-flex align-middle tracking-normal')}>
      <Quote className="size-3" />
      {all.length}
    </SourcePopover>
  )
}

/** All sources as chips, for a page that has room for them. */
export function Sources({ of, value = '', className }: { of: Entry | undefined; value?: string; className?: string }) {
  const { doc } = useApp()
  const read = useReadOnly()
  useDocVersion(doc, { throttleMs: 300 })
  useMediaVersion()
  const list = sourcesOf(of)
  if (!of || (read && !list.length)) return null
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <span className="text-xs font-medium text-muted-foreground">{tr('sources.title')}</span>
      {list.map((s) => {
        const m = s.media ? mediaOf(s.media) : undefined
        return (
          <button key={s.id} disabled={!canOpen(doc, s)} className="flex h-7 max-w-56 items-center gap-1.5 rounded-full bg-foreground/[0.06] pr-2.5 pl-1.5 text-xs font-medium enabled:hover:bg-foreground/10" title={spotText(s) || undefined} onClick={() => openSource(doc, s)}>
            {m ? <DocThumb m={m} className="size-4.5 shrink-0 rounded" /> : s.fact ? <Lightbulb className="size-3.5 shrink-0" /> : s.url ? <ExternalLink className="size-3.5 shrink-0" /> : <Quote className="size-3.5 shrink-0" />}
            <span className="truncate">{m ? docTitle(m) : nameOf(doc, s)}</span>
          </button>
        )
      })}
      {!read && (
        <SourcePopover panel={(close) => <Panel y={of} value={value} onDone={close} />} className="flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-muted-foreground hover:bg-foreground/[0.06]">
          <Quote className="size-3.5" /> {list.length ? '' : tr('sources.add')}
        </SourcePopover>
      )}
    </div>
  )
}
