import { number, tr } from '@/i18n'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChefHat } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { docTitle, guideOf, recipes } from '@/model/documents'
import { guideTime, topOf } from '@/model/guide'
import { readable } from '@/model/markdown'
import { hasPicture, type Media } from '@/model/media'
import { filteredMedia, makersOf } from '@/model/mediaFilter'
import { useMediaVersion } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { useMediaTexts } from '@/model/mediaText'
import { displayName, getThing, resolveWho } from '@/model/ops'
import { byRelevance, relevance, useUsageLoaded } from '@/model/usage'
import { useKeptScroll, useUi, type RecipeSort } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { ChoiceRow } from '../calendar/setting-row'
import { Empty } from '../Empty'
import { UploadRing } from '../photo/Steps'
import { OptionGroup, ViewOptions } from '../ViewOptions'
import { newGuide } from './add'
import { columnsIn, openDocument, SIZE_CHOICES } from './Documents'
import { coverOf } from './DocThumb'
import { spanText } from './format'

/** A recipe as a square: the dish, on it its name, how long it takes and what it is about, as much of it as there is room for. The smallest are only the picture. */
function Tile({ m, query }: { m: Media; query: string }) {
  const { doc } = useApp()
  const guide = guideOf(m), time = guide && guideTime(guide), title = docTitle(m), cover = guide ? coverOf(guide) : hasPicture(m) ? m : undefined, src = useAnySrc(cover, 1600)
  const about = guide && topOf(guide).about, facts = [...makersOf(doc, m).map((id) => displayName(getThing(doc, id))), time && spanText(time)].filter(Boolean).join(' · ')
  return (
    <button data-pick={filePick(m.id)} title={title} aria-label={title} className="@container/tile group relative block aspect-square w-full min-w-0 overflow-hidden rounded-3xl bg-(--guide-paper) text-left [--pick-gap:3px]" onClick={() => openDocument(m, query)}>
      {cover ? (
        <>
          {src && <img src={src} alt="" draggable={false} className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-103" />}
          <span aria-hidden className="absolute inset-0 hidden bg-linear-to-t from-black/75 via-black/20 via-45% to-transparent to-70% @min-[8rem]/tile:block" />
        </>
      ) : (
        <ChefHat className="absolute inset-0 m-auto size-1/3 text-foreground/15 @min-[8rem]/tile:top-[9%] @min-[8rem]/tile:left-[9%] @min-[8rem]/tile:m-0" />
      )}
      <span className={cn('absolute inset-x-0 bottom-0 hidden gap-0.5 p-3.5 @min-[8rem]/tile:grid @min-[14rem]/tile:p-5 @min-[22rem]/tile:gap-1.5 @min-[22rem]/tile:p-7', cover && 'text-white')}>
        <span className="line-clamp-2 text-base leading-tight font-semibold wrap-anywhere @min-[14rem]/tile:text-xl @min-[22rem]/tile:text-3xl @min-[22rem]/tile:tracking-tight">{title}</span>
        {facts && <span className={cn('truncate text-sm @min-[22rem]/tile:text-lg', cover ? 'text-white/80' : 'text-muted-foreground')}>{facts}</span>}
        {about && <span className="hidden text-sm leading-snug @min-[14rem]/tile:line-clamp-2 @min-[22rem]/tile:line-clamp-3 @min-[22rem]/tile:text-lg">{readable(about)}</span>}
      </span>
      <UploadRing id={m.id} className="absolute top-2.5 right-2.5" />
    </button>
  )
}

const SORTS: { value: RecipeSort['by']; label: string }[] = [{ value: 'name', label: tr('common.alphabet') }, { value: 'added', label: tr('common.date') }, { value: 'relevant', label: tr('sort.relevance') }]
const SORT: RecipeSort = { by: 'name', desc: false }, ACROSS = 2
/** How large the tiles are, and what they are sorted by. */
function RecipeOptions() {
  const sort = useUi((u) => u.recipeSort), across = useUi((u) => u.recipeAcross), { set } = useUi.getState()
  return (
    <ViewOptions help="recipe-view" changed={[across !== ACROSS, sort.by !== SORT.by || sort.desc !== SORT.desc]} onReset={() => set({ recipeAcross: ACROSS, recipeSort: SORT })}>
      <OptionGroup title={tr('everything.size')}>
        <Segmented label={tr('everything.size')} value={String(across)} options={SIZE_CHOICES} onChange={(n) => set({ recipeAcross: Number(n) as typeof across })} />
      </OptionGroup>
      <OptionGroup>
        {/* each starts the way one expects: most relevant first, A before Z */}
        <ChoiceRow label={tr('search.list-by')} value={sort.by} options={SORTS} onChange={(by) => by !== sort.by && set({ recipeSort: { by, desc: by !== 'name' } })} />
        <ChoiceRow label={tr('recipes.direction')} value={sort.desc ? 'desc' : 'asc'} options={[{ value: 'asc', label: tr('common.ascending') }, { value: 'desc', label: tr('common.descending') }]} onChange={(v) => set({ recipeSort: { ...sort, desc: v === 'desc' } })} />
      </OptionGroup>
    </ViewOptions>
  )
}

/** Every recipe as a square tile: whatever has a label for it. */
export function Recipes() {
  const { doc, user, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => recipes(), [media, texts, version])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => filteredMedia(doc, filter, all), [doc, filter, all, version])
  // what was opened just now moves nothing until one comes back
  const sort = useUi((u) => u.recipeSort), across = useUi((u) => u.recipeAcross), counted = useUsageLoaded()
  const sorted = useMemo(() => {
    const me = resolveWho(doc, user), out = sort.by === 'added' ? [...shown].sort((a, b) => b.createdAt - a.createdAt) : sort.by === 'relevant' ? byRelevance(shown, (m) => relevance(doc, m.id, me), docTitle) : [...shown].reverse()
    return sort.desc ? out : out.reverse()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, user, shown, sort, counted])
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  const box = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = grid.current!, ro = new ResizeObserver(() => setWidth(el.clientWidth))
    setWidth(el.clientWidth)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useKeptScroll(box, 'recipeScroll')
  return (
    <div className="absolute inset-0 bg-(--ground)">
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]">
        <div className="mx-auto max-w-[90rem] px-1">
          {all.length > 0 && (
            <div className="mb-3 flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{tr('views.recipes')}</h1>
              <span className="mr-auto text-base text-muted-foreground tabular-nums">{number(shown.length)}</span>
              <RecipeOptions />
            </div>
          )}
          <div ref={grid} className={cn('grid', across > 2 ? 'gap-2' : 'gap-3')} style={{ gridTemplateColumns: `repeat(${columnsIn(width, across)}, minmax(0, 1fr))` }}>
            {width > 0 && sorted.map((m) => <Tile key={m.id} m={m} query={query} />)}
          </div>
        </div>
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
