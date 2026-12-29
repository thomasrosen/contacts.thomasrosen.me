import { Fragment, useCallback, useEffect, useRef, type ReactNode } from 'react'
import { Clock, ExternalLink, Play, Timer as TimerIcon, Users } from '@/components/icons'
import { ListRow, RowText } from '@/components/ListRow'
import { useAnySrc } from '@/hooks/useMedia'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { durationsIn, mediaInGuide, sourcesInGuide, type Block, type Guide, type Part, type Step } from '@/model/guide'
import { hasPicture, isDocument, isVideo, type Media } from '@/model/media'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { fold } from '@/model/text'
import { pauseTimer, startTimer, useTimers } from '@/model/timers'
import { useUi } from '@/state/ui'
import { Group } from '../Grouped'
import { Markdown } from '../Markdown'
import { showPhoto } from '../photo/open'
import { DocThumb, GUIDE_ICONS, guideName } from './DocThumb'
import { openDocument } from './Documents'
import { allowSound } from './ring'
import { leftText, useNow } from './Timers'
import { WavePlayer } from './WavePlayer'

/*
 * A recipe or instructions as one reads them: a big picture, how long it takes, what is needed, and
 * every step with its pictures. How it is written: src/model/guide.ts.
 */

/** Everything in a guide knows which document it stands in and what else can be paged to. */
type In = { m: Media; all: string[] }

// ---------------------------------------------------------------- time spans

/** A time span in the words: a tap starts a timer, or holds the one that runs. */
function TimeSpan({ m, place, id, label, seconds, children }: { m: Media; place: string; id: string; label: string; seconds: number; children: string }) {
  const t = useTimers((s) => s.list.find((x) => x.media === m.id && x.key === id)), now = useNow(t?.ends !== undefined)
  return (
    <button
      type="button"
      title={t ? undefined : tr('timers.start')}
      className={cn('mx-0.5 inline-flex items-baseline gap-1 rounded-full px-2 font-semibold whitespace-nowrap transition active:scale-95', t ? 'bg-(--guide) text-white tabular-nums' : 'bg-(--guide)/12 text-(--guide-ink) hover:bg-(--guide)/20')}
      onClick={() => {
        allowSound()
        if (t) pauseTimer(t.id)
        else startTimer({ media: m.id, place, key: id, label, seconds })
      }}
    >
      <TimerIcon className={cn('size-[1.05em] shrink-0 self-center', t && t.ends === undefined && 'opacity-60')} />
      {children}
      {t && <span className="opacity-85">{leftText(t, now)}</span>}
    </button>
  )
}
/** Words in which every time span can be tapped. */
function Words({ m, place, label, text }: { m: Media; place: string; label: string; text: string }) {
  const words = useCallback(
    (s: string): ReactNode => {
      const found = durationsIn(s)
      let at = 0
      const out = found.map((d) => {
        const before = s.slice(at, d.from)
        at = d.to
        return (
          <Fragment key={d.from}>
            {before}
            <TimeSpan m={m} place={place} id={`${place} ${s.slice(Math.max(0, d.from - 16), d.to)}`} label={label} seconds={d.seconds}>
              {s.slice(d.from, d.to)}
            </TimeSpan>
          </Fragment>
        )
      })
      return found.length ? [...out, s.slice(at)] : s
    },
    [m, place, label],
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
  if (!m || m.deletedAt) return <p className="rounded-2xl bg-foreground/5 px-4 py-6 text-center text-sm text-muted-foreground">{tr('common.not-found')}</p>
  if (m.mime.startsWith('audio/'))
    return (
      <figure>
        <WavePlayer m={m} small />
        {words && <Caption>{words}</Caption>}
      </figure>
    )
  if (!hasPicture(m))
    return (
      <div className="overflow-hidden rounded-2xl bg-foreground/4">
        <ListRow onClick={() => open(id, all)}>
          <DocThumb m={m} className="size-10 shrink-0 rounded-md" />
          <RowText title={words || docTitle(m)} />
        </ListRow>
      </div>
    )
  return (
    <figure>
      <button data-media={id} className={cn('relative block w-full overflow-hidden rounded-2xl bg-foreground/5', className)} style={className ? undefined : { aspectRatio: m.w && m.h ? Math.max(0.8, m.w / m.h) : 4 / 3 }} title={words || tr('common.photo-open')} onClick={(e) => open(id, all, e.currentTarget)}>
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
  <figcaption className="mt-1.5 px-1 text-sm text-muted-foreground">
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
        <ul key={i} className="grid gap-1.5">
          {b.items.map((item, j) => (
            <li key={j} className="flex gap-2.5">
              <span className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-(--guide)" />
              <div className="grid min-w-0 flex-1 gap-1.5">
                <Blocks {...at} blocks={item} />
              </div>
            </li>
          ))}
        </ul>
      )
    return (
      <div key={i} className={cn('wrap-anywhere whitespace-pre-wrap', b.t === 'quote' && 'rounded-2xl bg-(--guide)/10 px-4 py-3')}>
        <Words m={at.m} place={at.place} label={at.label} text={b.text} />
      </div>
    )
  })
}

/** "500 g Mehl": how much stands out. */
const AMOUNT = /^((?:ca\.\s*)?(?:\d+(?:[.,/]\d+)?\s?[½¼¾⅓⅔]?|[½¼¾⅓⅔])(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?(?:\s?(?:kg|g|mg|ml|cl|dl|l|cm|mm|m|EL|TL|tbsp|tsp|cups?|oz|lbs?|Pck\.|Pkg\.|Stk\.|Stück|Dosen?|Zehen?|Prisen?|Bund|x|×)(?![\p{L}\p{N}]))?)\s+(?=\S)/u
/** What one needs: a card with a line for each. */
function Needs({ needs, title, ...at }: In & { needs: Part[]; title: string }) {
  return (
    <section className="rounded-3xl bg-card p-5 shadow-xs ring-1 ring-black/5 dark:ring-white/10" data-place="needs">
      {needs.map((p, i) => (
        <div key={i} className={cn(i > 0 && 'mt-5')}>
          {(p.title || !i) && <h2 className={cn('mb-2 tracking-tight', p.level > 2 && p.title ? 'text-base font-semibold text-(--guide-ink)' : 'text-xl font-bold')}>{p.title || title}</h2>}
          {p.before.map((b, j) =>
            b.t === 'list' ? (
              <ul key={j} className="divide-y divide-foreground/8">
                {b.items.map((item, k) => {
                  const [first, ...rest] = item, amount = first?.t === 'text' ? AMOUNT.exec(first.text) : null
                  return (
                    <li key={k} className="grid gap-1.5 py-2 leading-snug">
                      {first?.t === 'text' && (
                        <span className="wrap-anywhere">
                          {amount && <strong className="font-semibold tabular-nums">{amount[1]} </strong>}
                          <Markdown text={first.text.slice(amount?.[0].length ?? 0)} />
                        </span>
                      )}
                      <Blocks {...at} place="needs" label={title} blocks={first?.t === 'text' ? rest : item} />
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div key={j} className="my-2">
                <Blocks {...at} place="needs" label={title} blocks={[b]} />
              </div>
            ),
          )}
        </div>
      ))}
    </section>
  )
}

function StepCard({ step, place, ...at }: In & { step: Step; place: string }) {
  const label = step.title ?? tr('guide.step', { step: step.n })
  // pictures stand beside the words where there is room
  const beside = step.blocks.filter((b) => b.t === 'media' && b.ids.every((id) => hasPicture(mediaOf(id) ?? { name: '', mime: '' }))), rest = step.blocks.filter((b) => !beside.includes(b))
  return (
    <li data-place={place} className="scroll-mt-32 overflow-hidden rounded-3xl bg-card p-5 shadow-xs ring-1 ring-black/5 dark:ring-white/10">
      <div className={cn('grid gap-4', beside.length > 0 && rest.length > 0 && '@2xl/steps:grid-cols-[1fr_minmax(0,18rem)]')}>
        <div className="flex min-w-0 gap-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-(--guide) text-lg font-bold text-white tabular-nums">{step.n}</span>
          <div className="grid min-w-0 flex-1 content-start gap-3 pt-1 text-base leading-relaxed">
            {step.title && (
              <h3 className="text-lg leading-snug font-semibold tracking-tight">
                <Markdown text={step.title} />
              </h3>
            )}
            <Blocks {...at} place={place} label={label} blocks={rest} />
          </div>
        </div>
        {beside.length > 0 && (
          <div className="grid content-start gap-3">
            <Blocks {...at} place={place} label={label} blocks={beside} />
          </div>
        )}
      </div>
    </li>
  )
}

// ---------------------------------------------------------------- all of it

/** What stands big at the top: the first picture before the rest; a table or a recording stays where it is. */
function lead(g: Guide): { cover?: string; words?: string; intro: Block[] } {
  if (!g.cover) return { intro: g.intro }
  const intro: Block[] = [{ t: 'media', ids: [g.cover], words: g.coverWords }, ...g.intro], isPicture = (id: string) => !!mediaOf(id) && hasPicture(mediaOf(id)!)
  // one that isn't there (yet) keeps its place
  const at = isPicture(g.cover) || !mediaOf(g.cover) ? 0 : intro.findIndex((b) => b.t === 'media' && b.ids.length === 1 && isPicture(b.ids[0])), it = intro[at]
  return it?.t === 'media' ? { cover: it.ids[0], words: it.words, intro: intro.filter((b) => b !== it) } : { intro }
}

const PEOPLE = /portion|person|serv/i
export function GuideView({ m, guide, side }: { m: Media; guide: Guide; /** in the side pane */ side?: boolean }) {
  useMediaVersion()
  const root = useRef<HTMLElement>(null), Icon = GUIDE_ICONS[guide.kind], title = m.props.title || docTitle(m)
  const at: In = { m, all: mediaInGuide(guide) }, { cover, words, intro } = lead(guide), needs = guide.kind === 'recipe' ? tr('guide.ingredients') : tr('guide.material')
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
    <article ref={root} data-doc-text data-guide={guide.kind} className={cn('@container/guide mx-auto select-text', side ? 'grid gap-4' : 'max-w-6xl px-3 pb-24 sm:px-6')}>
      {cover && <Shown id={cover} words={words} all={at.all} className={side ? 'aspect-video' : 'aspect-4/3 max-h-[60dvh] rounded-3xl @2xl/guide:aspect-21/9'} />}
      <header className={cn('grid gap-3', !side && 'py-6')} data-place="top">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-(--guide-ink)">
          <Icon filled className="size-5" /> {guideName(guide.kind)}
        </p>
        <h1 className={cn('font-bold tracking-tight text-balance wrap-anywhere', side ? 'text-2xl' : 'text-3xl @2xl/guide:text-4xl')}>{title}</h1>
        {intro.length > 0 && (
          <div className="grid max-w-prose gap-3 text-base leading-relaxed text-foreground/85">
            <Blocks {...at} place="top" label={title} blocks={intro} />
          </div>
        )}
        {guide.details.length > 0 && (
          <dl className="mt-1 flex flex-wrap gap-2">
            {guide.details.map((d, i) => {
              const time = durationsIn(d.value).length > 0, Sign = time ? Clock : PEOPLE.test(d.label) ? Users : undefined
              return (
                <div key={i} className="rounded-2xl bg-card px-4 py-2.5 shadow-xs ring-1 ring-black/5 dark:ring-white/10">
                  <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                    {Sign && <Sign className="size-3.5" />} {d.label}
                  </dt>
                  <dd className={cn('text-base font-semibold', time && '-mx-1')}>
                    <Words m={m} place="top" label={d.label} text={d.value} />
                  </dd>
                </div>
              )
            })}
          </dl>
        )}
      </header>
      <div className={cn('grid items-start gap-4', !side && guide.needs.length > 0 && '@4xl/guide:grid-cols-[20rem_1fr] @4xl/guide:gap-6')}>
        {guide.needs.length > 0 && (
          <div className={cn(!side && '@4xl/guide:sticky @4xl/guide:top-0')}>
            <Needs {...at} needs={guide.needs} title={needs} />
          </div>
        )}
        <div className="@container/steps grid min-w-0 gap-6">
          {guide.parts.map((p, i) => (
            <section key={i} className="grid gap-3" data-place={`part ${i}`}>
              {p.title && (
                <h2 className={cn('px-1 tracking-tight', p.level > 2 ? 'text-lg font-semibold' : 'text-xl font-bold')}>
                  <Markdown text={p.title} />
                </h2>
              )}
              <div className="grid max-w-prose gap-3 px-1 text-base leading-relaxed empty:hidden">
                <Blocks {...at} place={`part ${i}`} label={p.title ?? title} blocks={p.before} />
              </div>
              {p.steps.length > 0 && (
                <ol className="grid gap-3">
                  {p.steps.map((s) => (
                    <StepCard key={s.n} {...at} step={s} place={`step ${i}.${s.n}`} />
                  ))}
                </ol>
              )}
              <div className="grid max-w-prose gap-3 px-1 text-base leading-relaxed empty:hidden">
                <Blocks {...at} place={`part ${i}`} label={p.title ?? title} blocks={p.after} />
              </div>
            </section>
          ))}
          {!side && <GuideSource guide={guide} />}
        </div>
      </div>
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
    <Group title={tr('common.source')}>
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
