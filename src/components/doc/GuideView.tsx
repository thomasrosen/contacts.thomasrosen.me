import { Fragment, useCallback, useEffect, useRef, type ReactNode } from 'react'
import { ExternalLink, Play } from '@/components/icons'
import { ListRow, RowText } from '@/components/ListRow'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { useAnySrc } from '@/hooks/useMedia'
import { tr } from '@/i18n'
import { dayText } from '@/i18n/when'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { durationsIn, mediaInGuide, needsIn, needsOf, sourcesInGuide, type Block, type Detail, type Guide, type Need, type Part, type Step } from '@/model/guide'
import { hasPicture, isDocument, isVideo, type Media } from '@/model/media'
import { makersOf } from '@/model/mediaFilter'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { fold } from '@/model/text'
import { findIn, isSure } from '@/model/textFind'
import { files } from '@/model/textLinks'
import { findTimer, useTimers } from '@/model/timers'
import { useUi } from '@/state/ui'
import { Chip } from '../facts/parts'
import { Group } from '../Grouped'
import { Markdown } from '../Markdown'
import { Mention } from '../Mention'
import { showPhoto } from '../photo/open'
import { DocThumb } from './DocThumb'
import { openDocument } from './Documents'
import { TimerPill } from './TimerPill'
import { leftText, useNow } from './Timers'
import { WavePlayer } from './WavePlayer'

/*
 * A recipe or instructions as one reads them: the same text as in the editor, one thing below the other,
 * with every chapter and every step in a block of its own. Each step says what it needs, how long something
 * takes starts a timer, and whatever has a page in the address book leads there. How it is written: src/model/guide.ts.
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
      <button data-media={id} className={cn('relative block w-full overflow-hidden rounded-xl bg-foreground/5', className)} style={className ? undefined : { aspectRatio: m.w && m.h ? Math.max(0.8, m.w / m.h) : 4 / 3 }} title={words || tr('common.photo-open')} onClick={(e) => open(id, all, e.currentTarget)}>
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
  <figcaption className="mt-2 text-sm text-muted-foreground">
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
        <ul key={i} className="grid list-disc gap-1.5 pl-5 marker:text-muted-foreground">
          {b.items.map((item, j) => (
            <li key={j} className="pl-1">
              <div className="grid gap-1.5">
                <Blocks {...at} blocks={item} />
              </div>
            </li>
          ))}
        </ul>
      )
    if (b.t === 'details') return <Details key={i} {...at} details={b.details} />
    return (
      <div key={i} className={cn('wrap-anywhere whitespace-pre-wrap', b.t === 'quote' && 'border-l-3 border-(--guide-line) pl-4 text-muted-foreground')}>
        <Words m={at.m} place={at.place} label={at.label} text={b.text} />
      </div>
    )
  })
}

/** What belongs together, on a sheet of its own. */
const block = 'grid gap-4 rounded-2xl border border-(--guide-line) bg-(--guide-paper) p-5 @2xl/guide:px-8 @2xl/guide:py-7'
/** A chapter, or a smaller one: `inside` a block, or above one. */
const Heading = ({ text, level, inside }: { text: string; level: number; inside?: boolean }) =>
  level > 2 ? (
    <h3 className={cn('text-xl font-semibold text-(--guide-ink) @2xl/guide:text-2xl', inside ? 'not-first:mt-3' : 'px-1 pt-3')}>
      <Markdown text={text} />
    </h3>
  ) : (
    <h2 className="px-1 pt-5 text-2xl font-semibold text-(--guide-ink) @2xl/guide:text-3xl">
      <Markdown text={text} />
    </h2>
  )

/** Ingredients or material: a plain list. Its smaller headings ("Für den Guss") stand in the same block, the next chapter begins its own. */
function Needs({ needs, title, ...at }: In & { needs: Part[]; title: string }) {
  const chapters: Part[][] = []
  for (const p of needs) if (chapters.length && p.level > 2) chapters.at(-1)!.push(p)
    else chapters.push([p])
  return chapters.map((parts, i) => {
    const [first] = parts, own = first.level > 0 && first.level < 3 && first.title ? first.title : title
    return (
      <section key={i} className="grid gap-3" data-place="needs">
        <Heading text={own} level={2} />
        <div className={block}>
          {parts.map((p, j) => (
            <Fragment key={j}>
              {p.title && p.title !== own && <Heading text={p.title} level={3} inside />}
              <Blocks {...at} place="needs" label={title} blocks={p.before} />
            </Fragment>
          ))}
        </div>
      </section>
    )
  })
}

/** `needs`: what this step takes; `before`: what an earlier one took already, whose amount would be there twice. */
function StepBlock({ step, place, needs, before, ...at }: In & { step: Step; place: string; needs: Need[]; before: Set<Need> }) {
  const label = step.title ?? tr('guide.step', { step: step.n })
  return (
    <li data-place={place} className={cn(block, 'scroll-mt-32 grid-cols-[auto_minmax(0,1fr)] gap-x-4 @2xl/guide:gap-x-6')}>
      <span className="min-w-5 text-2xl leading-snug font-semibold text-(--guide-ink) tabular-nums">{step.n}</span>
      <div className="grid content-start gap-3">
        {step.title && (
          <h3 className="pt-0.5 text-lg leading-snug font-semibold @2xl/guide:text-xl">
            <Markdown text={step.title} />
          </h3>
        )}
        {needs.length > 0 && (
          <p className="text-sm leading-relaxed text-muted-foreground @2xl/guide:text-base" title={tr('guide.for-step')} aria-label={tr('guide.for-step')}>
            {needs.map((n, i) => (
              <Fragment key={i}>
                {i > 0 && ', '}
                <Words m={at.m} place={place} label={label} text={before.has(n) ? n.short : n.text} />
              </Fragment>
            ))}
          </p>
        )}
        <Blocks {...at} place={place} label={label} blocks={step.blocks} />
      </div>
    </li>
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

const Details = ({ details, m, place }: Where & { details: Detail[] }) => (
  <dl className="grid gap-1">
    {details.map((d, i) => (
      <div key={i} className="flex flex-wrap gap-x-2">
        <dt className="text-muted-foreground">{d.label}:</dt>
        <dd className="min-w-0 wrap-anywhere">
          <Words m={m} place={place} label={d.label} text={d.value} />
        </dd>
      </div>
    ))}
  </dl>
)

/** Whose it is, and since when it is here. */
function Whose({ m }: { m: Media }) {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 1000 })
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground select-none [&>button]:bg-(--guide-ink)/8">
      {makersOf(doc, m).map((id) => <Chip key={id} id={id} />)}
      <span>{tr('guide.added', { date: dayText(m.createdAt) })}</span>
    </div>
  )
}

export function GuideView({ m, guide, side }: { m: Media; guide: Guide; /** in the side pane */ side?: boolean }) {
  useMediaVersion()
  const root = useRef<HTMLElement>(null), title = m.props.title || docTitle(m), taken = takenBy(guide)
  const at: In = { m, all: mediaInGuide(guide) }
  // the first line is only the title where nothing else is
  const intro: Block[] = guide.loose && guide.title && fold(guide.title) !== fold(title) ? [{ t: 'text', text: guide.title }, ...guide.intro] : guide.intro
  // gone to from a timer, from the search or from a source
  const spot = useUi((u) => (u.docSpot?.media === m.id ? u.docSpot : null))
  useEffect(() => {
    if (!spot || !root.current) return
    const words = spot.words && fold(spot.words), all = [...root.current.querySelectorAll<HTMLElement>('[data-place]')]
    const el = all.find((x) => (spot.place ? x.dataset.place === spot.place : words && fold(x.textContent).includes(words)))
    // the page is still coming in
    const timer = setTimeout(() => el?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60)
    return () => clearTimeout(timer)
  }, [spot])
  return (
    <article ref={root} data-doc-text data-guide className={cn('@container/guide mx-auto w-full font-serif text-base leading-relaxed select-text', side ? 'rounded-2xl bg-(--guide-page) p-3' : 'max-w-2xl px-1 pb-24 sm:px-0')}>
      <div className="grid gap-3 @2xl/guide:text-lg @2xl/guide:leading-relaxed">
        <header className="grid gap-4 px-1 pt-2 pb-1" data-place="top">
          <h1 className={cn('leading-tight font-semibold text-balance wrap-anywhere', side ? 'text-2xl' : 'text-3xl @2xl/guide:text-4xl')}>{title}</h1>
          <Whose m={m} />
          <Blocks {...at} place="top" label={title} blocks={intro} />
        </header>
        {guide.needs.length > 0 && <Needs {...at} needs={guide.needs} title={guide.kind === 'recipe' ? tr('guide.ingredients') : tr('guide.material')} />}
        {guide.parts.map((p, i) => {
          const place = `part ${i}`, label = p.title ?? title, words = (blocks: Block[]) =>
            blocks.length > 0 && (
              <div className={block}>
                <Blocks {...at} place={place} label={label} blocks={blocks} />
              </div>
            )
          return (
            <section key={i} className="grid gap-3" data-place={place}>
              {p.title && <Heading text={p.title} level={Math.min(p.level, 3)} />}
              {words(p.before)}
              {p.steps.length > 0 && (
                <ol className="grid gap-3">
                  {p.steps.map((s) => (
                    <StepBlock key={s.n} {...at} {...taken.get(s)!} step={s} place={`step ${i}.${s.n}`} />
                  ))}
                </ol>
              )}
            </section>
          )
        })}
      </div>
      {!side && guide.source && (
        <div className="-mx-3 mt-8 font-sans">
          <GuideSource guide={guide} />
        </div>
      )}
    </article>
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
