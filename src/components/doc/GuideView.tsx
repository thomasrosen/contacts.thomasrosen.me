import { Fragment, useCallback, useEffect, useRef, type ReactNode } from 'react'
import { GlassButton } from '@/components/glass/GlassButton'
import { Checklist, ChevronLeft, ChevronRight, ExternalLink, Play, Skillet } from '@/components/icons'
import { ListRow, RowText } from '@/components/ListRow'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { useAnySrc } from '@/hooks/useMedia'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { amountIn, durationsIn, guideTime, mediaInGuide, needsIn, needsOf, placeOf, sourcesInGuide, type Block, type Guide, type Need, type Part, type Step } from '@/model/guide'
import { hasPicture, isDocument, isVideo, type Media } from '@/model/media'
import { makersOf } from '@/model/mediaFilter'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { displayName, getThing } from '@/model/ops'
import { fold } from '@/model/text'
import { findIn, isSure } from '@/model/textFind'
import { files } from '@/model/textLinks'
import { findTimer, useTimers } from '@/model/timers'
import { withoutMarks } from '@/model/writtenText'
import { useUi } from '@/state/ui'
import { Group } from '../Grouped'
import { Markdown } from '../Markdown'
import { Mention } from '../Mention'
import { showPhoto } from '../photo/open'
import { DocThumb } from './DocThumb'
import { openDocument } from './Documents'
import { spanText } from './format'
import { cardsOf, useGuideCard, type Card } from './guidePages'
import { TimerPill } from './TimerPill'
import { leftText, useNow } from './Timers'
import { WavePlayer } from './WavePlayer'

/*
 * A recipe or instructions as one reads them, like Apple shows them: the same text as in the editor, as cards (guidePages.ts).
 * On a computer they stand below each other, white on grey, first the cover as a square; a phone shows one at a time, as large
 * as the screen, to go on with a button or by swiping. Each step says what it needs, how long something takes starts a timer, and
 * whatever has a page in the address book leads there. How it is written: src/model/guide.ts.
 */

/** Everything in a guide knows which document it stands in and what else can be paged to. */
type In = { m: Media; all: string[] }

// ---------------------------------------------------------------- words

/** A time span in the words: a timer to start, or the one that runs. */
function TimeSpan({ m, place, id, label, seconds, children }: { m: Media; place: string; id: string; label: string; seconds: number; children: string }) {
  const spot = { media: m.id, place, key: id, label, seconds }, t = useTimers((s) => findTimer(spot, s.list)), now = useNow(t?.ends !== undefined)
  return (
    <TimerPill spot={spot} t={t}>
      {t ? <span className="tabular-nums">{leftText(t, now)}</span> : children}
    </TimerPill>
  )
}
/** Words in which every time span can be tapped, and everybody and everything the address book knows. */
function Words({ m, place, label, text }: { m: Media; place: string; label: string; text: string }) {
  const { doc } = useApp(), version = useDocVersion(doc, { throttleMs: 1000 })
  const words = useCallback(
    (s: string): ReactNode => {
      const times = durationsIn(s).map((d) => ({ ...d, ids: [] as string[] }))
      const named = findIn(doc, s, { files: files(), near: m.links.map((l) => l.thing), not: [...(m.props.notOn ?? []), `media:${m.id}`], means: m.props.means }).filter((f) => f.kind === 'thing' && isSure(f) && !times.some((d) => d.from < f.to && d.to > f.from))
      const found = [...times, ...named.map((f) => ({ ...f, seconds: 0 }))].sort((a, b) => a.from - b.from)
      let at = 0
      const out = found.map((d) => {
        const before = s.slice(at, d.from), it = s.slice(d.from, d.to)
        at = d.to
        return (
          <Fragment key={d.from}>
            {before}
            {d.ids.length ? (
              <Mention ids={d.ids} words={it} />
            ) : (
              <TimeSpan m={m} place={place} id={`${place} ${s.slice(Math.max(0, d.from - 16), d.to)}`} label={label} seconds={d.seconds}>
                {it}
              </TimeSpan>
            )}
          </Fragment>
        )
      })
      return found.length ? [...out, s.slice(at)] : s
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, version, m, place, label],
  )
  return <Markdown text={text} words={words} />
}

// ---------------------------------------------------------------- pictures and other files

const open = (id: string, all: string[], from?: HTMLElement) => {
  const m = mediaOf(id)
  if (m && isDocument(m)) return openDocument(m)
  showPhoto(id, { list: all.filter((x) => hasPicture(mediaOf(x) ?? { name: '', mime: '' })), from })
}
/** A file of the library where the text wants it: a picture, a video, a recording that plays right there, or a document to open. */
function Shown({ id, words, all, className }: { id: string; words?: string; all: string[]; className?: string }) {
  const m = mediaOf(id), src = useAnySrc(m, 1600, !!m && hasPicture(m))
  if (!m || m.deletedAt) return <p className="rounded-xl bg-foreground/5 px-4 py-6 text-center text-sm text-muted-foreground">{tr('common.not-found')}</p>
  if (m.mime.startsWith('audio/'))
    return (
      <figure>
        <WavePlayer m={m} small />
        {words && <Caption>{words}</Caption>}
      </figure>
    )
  if (!hasPicture(m))
    return (
      <div className="overflow-hidden rounded-xl bg-foreground/4">
        <ListRow onClick={() => open(id, all)}>
          <DocThumb m={m} className="size-10 shrink-0 rounded-md" />
          <RowText title={words || docTitle(m)} />
        </ListRow>
      </div>
    )
  return (
    <figure>
      <button data-media={id} className={cn('relative block w-full overflow-hidden rounded-2xl bg-foreground/5', className)} style={className ? undefined : { aspectRatio: m.w && m.h ? Math.max(1, m.w / m.h) : 4 / 3 }} title={words || tr('common.photo-open')} onClick={(e) => open(id, all, e.currentTarget)}>
        {src && <img src={src} alt={words ?? ''} draggable={false} className="absolute inset-0 size-full object-cover" />}
        {isVideo(m) && (
          <span className="absolute inset-0 m-auto flex size-16 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md">
            <Play filled className="size-9" />
          </span>
        )}
      </button>
      {words && <Caption>{words}</Caption>}
    </figure>
  )
}
const Caption = ({ children }: { children: string }) => (
  <figcaption className="mt-2 text-base leading-snug text-muted-foreground">
    <Markdown text={children} />
  </figcaption>
)

// ---------------------------------------------------------------- blocks

type Where = In & { place: string; label: string }
function Blocks({ blocks, ...at }: Where & { blocks: Block[] }) {
  return blocks.map((b, i) => {
    if (b.t === 'media')
      return (
        <div key={i} className={cn(b.ids.length > 1 && 'grid grid-cols-2 gap-2')}>
          {b.ids.map((id) => (
            <Shown key={id} id={id} words={b.words} all={at.all} className={b.ids.length > 1 ? 'aspect-square' : undefined} />
          ))}
        </div>
      )
    if (b.t === 'list')
      return (
        <ul key={i} className="grid list-disc gap-2 pl-6 marker:text-muted-foreground">
          {b.items.map((item, j) => (
            <li key={j}>
              <div className="grid gap-2">
                <Blocks {...at} blocks={item} />
              </div>
            </li>
          ))}
        </ul>
      )
    if (b.t === 'table') return <Table key={i} {...at} head={b.head} rows={b.rows} />
    if (b.t === 'details') return <Table key={i} {...at} rows={b.details.map((d) => [d.label, d.value])} />
    return (
      <div key={i} className={cn('wrap-anywhere whitespace-pre-wrap', b.t === 'quote' && 'border-l-3 border-(--guide-line) pl-4 text-muted-foreground')}>
        <Words m={at.m} place={at.place} label={at.label} text={b.text} />
      </div>
    )
  })
}
/** Lines with a hairline between them. Without a `head` the first column names what stands in the second. */
function Table({ head, rows, m, place, label }: Where & { head?: string[]; rows: string[][] }) {
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full border-collapse text-left text-lg leading-snug">
        {head?.some(Boolean) && (
          <thead className="text-base text-muted-foreground">
            <tr>
              {head.map((cell, i) => (
                <th key={i} className="py-2 pr-4 font-normal last:pr-0">
                  <Markdown text={cell} />
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i} className="border-t border-(--guide-line) in-[table:not(:has(thead))]:first:border-0">
              {cells.map((cell, j) => (
                <td key={j} className={cn('py-3 pr-4 align-top wrap-anywhere last:pr-0', !head && (j ? 'text-right' : 'text-muted-foreground'))}>
                  <Words m={m} place={place} label={label} text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------- cards

/** How all of it is shown: `paged` one card fills the screen of a phone, else they stand below each other; `side`: in the side pane. */
type Look = In & { paged: boolean; side?: boolean }
/** A card: white and round, or the whole screen. */
const Sheet = ({ paged, className, children }: { paged: boolean; className?: string; children: ReactNode }) => (
  <div className={cn('grid content-start gap-5', !paged && 'rounded-[1.75rem] bg-(--guide-paper) p-5 @lg/guide:rounded-[2.25rem] @lg/guide:p-10', className)}>{children}</div>
)
/** What a chapter is called, above its cards. */
const Chapter = ({ text, flush }: { text: string; flush?: boolean }) => (
  <h2 className={cn('text-3xl font-semibold tracking-tight wrap-anywhere', !flush && 'px-1')}>
    <Markdown text={text} />
  </h2>
)

/** The dish as large as there is room, on it what it is called, whose it is and how long it takes. Without a picture only that. */
function Cover({ m, all, paged, side, title, guide, card, children }: Look & { title: string; guide: Guide; card: Extract<Card, { kind: 'cover' }>; /** the buttons */ children?: ReactNode }) {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 1000 })
  const { picture, about, portions } = card, src = useAnySrc(picture, 1600), time = guideTime(guide), many = portions && withoutMarks(portions)
  const facts = [...makersOf(doc, m).map((id) => displayName(getThing(doc, id))), time && spanText(time), many && (/^\d+(?:\s*[-–]\s*\d+)?$/.test(many) ? tr('guide.serves', { n: many }) : many)].filter(Boolean)
  const words = (
    <div className={cn('grid gap-2', picture && 'pointer-events-none text-white [&_[role=link]]:pointer-events-auto')}>
      <h1 className={cn('leading-[1.1] font-semibold tracking-tight text-balance wrap-anywhere', side ? 'text-2xl' : 'text-4xl')}>{title}</h1>
      {facts.length > 0 && <p className={cn('text-lg leading-snug', picture ? 'text-white/80' : 'text-muted-foreground')}>{facts.join(' · ')}</p>}
      {about && (
        <div className={cn('line-clamp-4 leading-snug whitespace-pre-wrap', side ? 'text-base' : 'text-lg')}>
          <Markdown text={about} />
        </div>
      )}
    </div>
  )
  if (!picture)
    return paged ? (
      <div className="flex min-h-full flex-col justify-end">{words}</div>
    ) : (
      <Sheet paged={false}>
        {words}
        {children}
      </Sheet>
    )
  return (
    <div className={cn('relative isolate flex flex-col justify-end gap-6 overflow-hidden bg-neutral-800', paged ? 'h-full px-6 pb-(--guide-end)' : 'aspect-square rounded-[1.75rem] p-5 @lg/guide:rounded-[2.25rem] @lg/guide:p-10')}>
      <button className="absolute inset-0 -z-10" data-media={picture.id} title={tr('common.photo-open')} aria-label={tr('common.photo-open')} onClick={(e) => open(picture.id, all, e.currentTarget)}>
        {src && <img src={src} alt="" draggable={false} className="size-full object-cover" />}
        <span aria-hidden className="absolute inset-0 bg-linear-to-t from-black/75 via-black/25 via-45% to-transparent to-75%" />
        {isVideo(picture) && <Play filled className="absolute inset-0 m-auto size-20 text-white drop-shadow-lg" />}
      </button>
      {words}
      {children}
    </div>
  )
}

/** What is needed, one below the other, each on a card of its own; how much of it stands back. */
function Needs({ at: first, parts, title, paged, ...at }: Look & { at: number; parts: Part[]; title: string }) {
  const own = parts[0].level > 0 && parts[0].level < 3 && parts[0].title ? parts[0].title : title, paper = 'rounded-2xl bg-(--guide-paper) px-5 py-4'
  const row = (item: Block[], place: string) => {
    const [line, ...rest] = item, text = line?.t === 'text' ? line.text : '', many = amountIn(text)
    return (
      <div className={cn(paper, 'grid gap-2 wrap-anywhere')}>
        {text ? (
          <div className="whitespace-pre-wrap">
            {many && <span className="text-muted-foreground">{many}</span>}
            <Words m={at.m} place={place} label={own} text={text.slice(many.length)} />
          </div>
        ) : (
          line && <Blocks {...at} place={place} label={own} blocks={[line]} />
        )}
        {rest.length > 0 && <Blocks {...at} place={place} label={own} blocks={rest} />}
      </div>
    )
  }
  return (
    <div className={cn('grid gap-3 leading-snug', at.side ? 'text-base' : 'text-lg')}>
      <Chapter text={own} />
      {parts.map((p, i) => {
        const place = placeOf.needs(first + i)
        return (
          <section key={i} className="grid scroll-mt-24 gap-2" data-place={place}>
            {p.title && p.title !== own && (
              <h3 className="px-1 pt-3 text-xl font-semibold">
                <Markdown text={p.title} />
              </h3>
            )}
            {p.before.map((b, j) =>
              b.t === 'list' ? (
                <ul key={j} className="grid gap-2">
                  {b.items.map((item, k) => <li key={k}>{row(item, place)}</li>)}
                </ul>
              ) : (
                <div key={j} className={b.t === 'text' ? 'px-1 pt-2 text-muted-foreground' : b.t === 'media' ? undefined : paper}>
                  <Blocks {...at} place={place} label={own} blocks={[b]} />
                </div>
              ),
            )}
          </section>
        )
      })}
    </div>
  )
}

/** `needs`: what this step takes; `before`: what an earlier one took already, whose amount would be there twice. */
function StepCard({ step, chapter, place, needs, before, paged, side, ...at }: Look & { step: Step; chapter?: string; place: string; needs: Need[]; before: Set<Need> }) {
  const no = tr('guide.step', { step: step.n }), label = step.title ? withoutMarks(step.title) : no
  return (
    <Sheet paged={paged}>
      <div className="grid gap-2">
        <p className="text-base text-muted-foreground">
          {chapter && <><Markdown text={chapter} /> · </>}
          {no}
        </p>
        {step.title && (
          <h3 className={cn('leading-tight font-semibold tracking-tight wrap-anywhere', side ? 'text-xl' : 'text-3xl')}>
            <Markdown text={step.title} />
          </h3>
        )}
        {needs.length > 0 && (
          <p className="text-base leading-relaxed text-muted-foreground" title={tr('guide.for-step')} aria-label={tr('guide.for-step')}>
            {needs.map((n, i) => (
              <Fragment key={i}>
                {i > 0 && ', '}
                <Words m={at.m} place={place} label={label} text={before.has(n) ? n.short : n.text} />
              </Fragment>
            ))}
          </p>
        )}
      </div>
      <Blocks {...at} place={place} label={label} blocks={step.blocks} />
    </Sheet>
  )
}
/** All steps of a guide with what each takes. */
function takenBy(g: Guide) {
  const all = needsIn(g), seen = new Set<Need>(), out = new Map<Step, { needs: Need[]; before: Set<Need> }>()
  for (const step of g.parts.flatMap((p) => p.steps)) {
    const needs = needsOf(step, all)
    out.set(step, { needs, before: new Set(seen) })
    for (const n of needs) seen.add(n)
  }
  return out
}

// ---------------------------------------------------------------- all of it

/** The buttons of the cover: what one needs, and off to the first step. */
function StartButtons({ guide, cards, onGo }: { guide: Guide; cards: Card[]; onGo: (place: string) => void }) {
  const recipe = guide.kind === 'recipe', needs = cards.find((c) => c.kind === 'needs'), step = cards.find((c) => c.kind === 'step') ?? cards.find((c) => c.kind === 'words'), look = 'h-(--ctl) min-w-0 flex-1 gap-2 px-4 text-base font-medium @lg/guide:text-lg [&_svg]:size-5.5 [&_svg]:shrink-0'
  if (!needs && !step) return null
  return (
    <div className="flex gap-2">
      {needs && (
        <GlassButton className={look} onClick={() => onGo(needs.place)}>
          <Checklist />
          <span className="truncate">{recipe ? tr('guide.ingredients') : tr('guide.material')}</span>
        </GlassButton>
      )}
      {step && (
        <GlassButton className={look} onClick={() => onGo(step.place)}>
          {recipe ? <Skillet /> : <Play filled />}
          <span className="truncate">{recipe ? tr('guide.cook') : tr('timers.begin')}</span>
        </GlassButton>
      )}
    </div>
  )
}

export function GuideView({ m, guide, side }: { m: Media; guide: Guide; /** in the side pane */ side?: boolean }) {
  useMediaVersion()
  const { compact } = useApp(), paged = compact && !side, root = useRef<HTMLElement>(null)
  const title = m.props.title || docTitle(m), taken = takenBy(guide), all = mediaInGuide(guide), look = { m, all, paged, side }
  const cards = cardsOf(guide).filter((c) => c.kind !== 'source' || !side)
  const needsTitle = guide.kind === 'recipe' ? tr('guide.ingredients') : tr('guide.material')
  const now = useGuideCard((g) => (g.media === m.id ? g.at : 0)), at = Math.min(now, cards.length - 1)
  /** To a card, or to something in one. */
  const go = useCallback((el: HTMLElement | null | undefined, smooth = true) => {
    const box = root.current, card = el?.closest<HTMLElement>('[data-card]'), behavior = smooth ? 'smooth' : 'instant'
    if (!box || !el || !card) return
    if (!box.hasAttribute('data-paged')) return el.scrollIntoView({ block: 'start', behavior })
    box.scrollTo({ left: card.offsetLeft, behavior })
    card.scrollTo({ top: el === card ? 0 : el.offsetTop - 80 })
  }, [])
  const find = (place: string) => root.current?.querySelector<HTMLElement>(`[data-place="${CSS.escape(place)}"]`)
  // gone to from a timer, from the search or from a source
  const spot = useUi((u) => (u.docSpot?.media === m.id ? u.docSpot : null))
  useEffect(() => {
    if (!spot || !root.current) return
    const words = spot.words && fold(spot.words)
    // the page is still coming in
    const timer = setTimeout(() => go(spot.place ? find(spot.place) : words ? [...root.current!.querySelectorAll<HTMLElement>('[data-card]')].find((x) => fold(x.textContent).includes(words)) : null), 60)
    return () => clearTimeout(timer)
  }, [spot, go])
  // the top of the page and the timers know which card is there
  useEffect(() => {
    if (paged) useGuideCard.setState((g) => ({ media: m.id, at: g.media === m.id ? g.at : 0, cards: cardsOf(guide) }))
  }, [paged, m.id, guide])
  useEffect(() => (paged ? () => useGuideCard.setState({ media: '', at: 0, cards: [] }) : undefined), [paged, m.id])
  // turned round, the same card stays
  useEffect(() => {
    const box = root.current
    if (!paged || !box) return
    let width = box.clientWidth
    const ro = new ResizeObserver(() => {
      if (box.clientWidth === width) return
      width = box.clientWidth
      box.scrollTo({ left: useGuideCard.getState().at * width, behavior: 'instant' })
    })
    ro.observe(box)
    return () => ro.disconnect()
  }, [paged])

  const buttons = <StartButtons guide={guide} cards={cards} onGo={(place) => go(find(place))} />
  const show = (c: Card) => {
    if (c.kind === 'cover')
      return (
        <Cover {...look} title={title} guide={guide} card={c}>
          {!paged && !side && buttons}
        </Cover>
      )
    if (c.kind === 'needs') return <Needs {...look} at={c.at} parts={c.parts} title={needsTitle} />
    if (c.kind === 'step')
      return (
        <>
          {c.begins && !paged && <Chapter text={c.begins} />}
          <StepCard {...look} {...taken.get(c.step)!} step={c.step} place={c.place} chapter={c.chapter} />
        </>
      )
    if (c.kind === 'source') return <div className="-mx-3 text-base"><GuideSource guide={guide} /></div>
    const { blocks } = c, name = c.kind === 'words' ? c.title : undefined
    return (
      <>
        {name && <Chapter text={name} flush={paged} />}
        {(blocks.length > 0 || c.kind === 'info') && (
          <Sheet paged={paged}>
            {c.kind === 'info' && c.details.length > 0 && <Blocks m={m} all={all} place={c.place} label={title} blocks={[{ t: 'details', details: c.details }]} />}
            <Blocks m={m} all={all} place={c.place} label={name ?? title} blocks={blocks} />
          </Sheet>
        )}
      </>
    )
  }
  const text = cn('select-text', side ? 'text-lg leading-normal' : 'text-2xl leading-[1.4]')
  if (!paged)
    return (
      <article ref={root} data-doc-text className={cn('@container/guide relative mx-auto w-full', text, side ? 'rounded-3xl bg-(--guide-page) p-2.5' : 'max-w-2xl')}>
        <div className="grid gap-4">
          {cards.map((c, i) => {
            // a chapter begins with some room above it
            const begins = i > 0 && (c.kind === 'needs' || c.kind === 'words' || c.kind === 'source' || (c.kind === 'step' && !!c.begins))
            return (
              <section key={c.place} data-card data-place={c.place} className={cn('grid min-w-0 scroll-mt-24 gap-4', begins && (side ? 'pt-3' : 'pt-7'))}>
                {show(c)}
              </section>
            )
          })}
        </div>
      </article>
    )
  const step = (by: number) => go(root.current?.querySelectorAll<HTMLElement>('[data-card]')[at + by])
  const needs = cards.find((c) => c.kind === 'needs'), here = cards[at]
  return (
    <>
      <article
        ref={root}
        data-doc-text
        data-paged
        className={cn('@container/guide absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [--guide-end:calc(var(--edge-b)+3.5rem+var(--ctl)+1.25rem)] [scrollbar-width:none]', text)}
        onScroll={(e) => {
          const { scrollLeft, clientWidth } = e.currentTarget, at = Math.round(scrollLeft / Math.max(1, clientWidth))
          if (e.target === e.currentTarget && at !== useGuideCard.getState().at) useGuideCard.setState({ at })
        }}
      >
        {cards.map((c) => {
          const bare = c.kind === 'cover' && !!c.picture
          return (
            <section key={c.place} data-card data-place={c.place} className={cn('relative h-full w-full shrink-0 snap-start snap-always overflow-x-hidden overflow-y-auto overscroll-y-contain', !bare && 'px-6 pt-[calc(var(--safe-t)+5rem)] pb-(--guide-end)', c.kind === 'needs' || c.kind === 'source' ? 'bg-(--guide-page) px-4' : 'bg-(--guide-sheet)')}>
              {bare ? show(c) : <div className={cn('mx-auto grid max-w-2xl gap-5', c.kind === 'cover' && 'h-full')}>{show(c)}</div>}
            </section>
          )
        })}
      </article>
      {/* above the search; the timers stand above them (Timers.tsx) */}
      <div className="pointer-events-none absolute right-(--edge-r) bottom-[calc(var(--edge-b)+3.5rem)] left-(--edge-l) z-10 mx-auto max-w-2xl [&>*]:pointer-events-auto">
        {here.kind === 'cover' ? (
          buttons
        ) : (
          <div className="flex items-center gap-2 [&_svg]:size-6">
            <GlassButton className="size-(--ctl)" title={tr('common.back')} aria-label={tr('common.back')} onClick={() => step(-1)}>
              <ChevronLeft />
            </GlassButton>
            <span className="flex-1" />
            {needs && here.kind !== 'needs' && (
              <GlassButton className="size-(--ctl)" title={needsTitle} aria-label={needsTitle} onClick={() => go(find(needs.place))}>
                <Checklist />
              </GlassButton>
            )}
            {at < cards.length - 1 && (
              <GlassButton className="h-(--ctl) gap-1 pr-3.5 pl-5 text-base font-medium" onClick={() => step(1)}>
                {tr('common.next')}
                <ChevronRight />
              </GlassButton>
            )}
          </div>
        )}
      </div>
    </>
  )
}

/** Where it is from: the photo of a cookbook, a web page, somebody. */
export function GuideSource({ guide }: { guide: Guide }) {
  if (!guide.source) return null
  const files = sourcesInGuide(guide).flatMap((s) => s.ids).flatMap((id) => mediaOf(id) ?? []).filter((x) => !x.deletedAt)
  // what is not a file of the library, as it is written
  const words = sourcesInGuide(guide).reduceRight((text, s) => (s.ids.every((id) => mediaOf(id)) ? text.slice(0, s.from) + text.slice(s.to) : text), guide.source).replace(/^[\s,;]+|[\s,;]+$/g, '')
  return (
    <Group help="recipes" title={tr('common.source')}>
      {files.map((x) => (
        <ListRow key={x.id} onClick={(e) => open(x.id, files.map((f) => f.id), e.currentTarget.querySelector<HTMLElement>('[data-media]') ?? undefined)}>
          <span data-media={x.id} className="shrink-0 overflow-hidden rounded-md">
            <DocThumb m={x} className="size-10" />
          </span>
          <RowText title={docTitle(x)} />
        </ListRow>
      ))}
      {words && (
        <div className="flex items-center gap-2 px-3 py-2.5 text-sm wrap-anywhere">
          {/^https?:/.test(words) && <ExternalLink className="size-4 shrink-0 text-muted-foreground" />}
          <span className="min-w-0">
            <Markdown text={words} />
          </span>
        </div>
      )}
    </Group>
  )
}
