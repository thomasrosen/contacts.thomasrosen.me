import { tr } from '@/i18n'
import { dayText } from '@/i18n/when'
import { useMemo, useRef } from 'react'
import { ChefHat } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { docTitle, guideOf, recipes } from '@/model/documents'
import { guideTime } from '@/model/guide'
import { hasPicture, type Media } from '@/model/media'
import { filteredMedia, makersOf } from '@/model/mediaFilter'
import { useMediaVersion } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { useMediaTexts } from '@/model/mediaText'
import { displayName, getThing, resolveWho } from '@/model/ops'
import { byRelevance, relevance, useUsageLoaded } from '@/model/usage'
import { useKeptScroll, useUi } from '@/state/ui'
import { Empty } from '../Empty'
import { UploadRing } from '../photo/Steps'
import { RecipeSortButton } from '../SortButton'
import { ThingAvatar } from '../ThingAvatar'
import { newGuide } from './add'
import { openDocument } from './Documents'
import { coverOf } from './DocThumb'
import { spanText } from './format'

const TIME = 'text-sm whitespace-nowrap sm:text-base text-muted-foreground tabular-nums'
/** One line of the contents: the dish, its name, dots that lead to how long it takes, below it whose it is and since when it is here. */
function Entry({ m, query }: { m: Media; query: string }) {
  const { doc } = useApp()
  const guide = guideOf(m), time = guide && guideTime(guide), title = docTitle(m), cover = guide ? coverOf(guide) : hasPicture(m) ? m : undefined, src = useAnySrc(cover, 400)
  return (
    <button data-pick={filePick(m.id)} className="group flex w-full items-center gap-4 rounded-lg py-2 [--pick-gap:4px] text-left [contain-intrinsic-size:auto_5rem] [content-visibility:auto] md:gap-5 md:py-2.5" onClick={() => openDocument(m, query)}>
      <span className={cn('relative flex size-14 shrink-0 items-center justify-center text-(--guide-ink) md:size-16', cover && 'overflow-hidden rounded-lg border border-(--guide-line) bg-(--guide-page)')}>
        {cover ? src && <img src={src} alt="" draggable={false} className="size-full object-cover" /> : <ChefHat className="size-9 md:size-10" />}
        <UploadRing id={m.id} className="absolute top-1 right-1" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="relative block text-lg leading-snug">
          {/* the dots run under the whole last line; the name lies on them, so they begin right behind it, also when it takes two lines */}
          {!!time && (
            <span className="absolute inset-x-0 bottom-0 flex items-baseline gap-2">
              <span aria-hidden className="h-[3px] flex-1 bg-[radial-gradient(circle,currentColor_0.9px,transparent_1.2px)] bg-[length:7px_3px] bg-right text-foreground/35" />
              <span className={TIME}>{spanText(time)}</span>
            </span>
          )}
          <span className="relative bg-(--guide-paper) box-decoration-clone pr-2 font-medium break-words transition-colors group-hover:text-(--guide-ink)">{title}</span>
          {/* keeps its room in that line */}
          {!!time && <span aria-hidden className={cn(TIME, 'invisible inline-block pl-6')}>{spanText(time)}</span>}
        </span>
        <span className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
          {makersOf(doc, m).map((id) => (
            <span key={id} className="flex min-w-0 items-center gap-1.5 rounded-full bg-(--guide-ink)/8 py-0.5 pr-2.5 pl-0.5">
              <ThingAvatar thing={getThing(doc, id)} size={20} mark={false} />
              <span className="truncate">{displayName(getThing(doc, id))}</span>
            </span>
          ))}
          <span className="shrink-0">{dayText(m.createdAt)}</span>
        </span>
      </span>
    </button>
  )
}

/** Every recipe, like the contents of a cookbook: whatever has a label for it. */
export function Recipes() {
  const { doc, user, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => recipes(), [media, texts, version])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => filteredMedia(doc, filter, all), [doc, filter, all, version])
  // what was opened just now moves nothing until one comes back
  const sort = useUi((u) => u.recipeSort), counted = useUsageLoaded()
  const sorted = useMemo(() => {
    const me = resolveWho(doc, user), out = sort.by === 'added' ? [...shown].sort((a, b) => b.createdAt - a.createdAt) : sort.by === 'relevant' ? byRelevance(shown, (m) => relevance(doc, m.id, me), docTitle) : [...shown].reverse()
    return sort.desc ? out : out.reverse()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, user, shown, sort, counted])
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  const box = useRef<HTMLDivElement>(null)
  useKeptScroll(box, 'recipeScroll')
  return (
    <div className="absolute inset-0 bg-(--ground)">
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+var(--row-h,0px)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))] font-serif">
        {shown.length > 0 && (
          <div className="mx-auto max-w-2xl rounded-2xl border border-(--guide-line) bg-(--guide-paper) px-4 pt-8 pb-6 sm:px-10 sm:pt-12 sm:pb-10">
            <h1 className="mb-4 text-center text-3xl font-semibold tracking-tight text-(--guide-ink) sm:mb-6 sm:text-4xl">{tr('views.recipes')}</h1>
            <div aria-hidden className="mb-3 h-1 border-y border-(--guide-ink)/30" />
            <div className="mb-1 flex justify-end">
              <RecipeSortButton />
            </div>
            {sorted.map((m) => <Entry key={m.id} m={m} query={query} />)}
          </div>
        )}
      </div>
      {!shown.length && (
        <Empty fill icon={ChefHat} title={all.length ? tr('common.no-results') : tr('recipes.empty')} text={all.length ? undefined : tr('recipes.empty-hint')} className="pr-(--pane-r) pl-(--pane-l)">
          {!all.length && (
            <Button className="h-11 rounded-full px-5 text-base" onClick={() => void newGuide('recipe', user)}>
              {tr('recipes.add')}
            </Button>
          )}
        </Empty>
      )}
    </div>
  )
}
