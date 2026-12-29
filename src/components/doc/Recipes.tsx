import { tr } from '@/i18n'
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
import { filteredMedia } from '@/model/mediaFilter'
import { useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { useKeptScroll } from '@/state/ui'
import { Empty } from '../Empty'
import { UploadRing } from '../photo/Steps'
import { newGuide } from './add'
import { openDocument } from './Documents'
import { coverOf } from './DocThumb'
import { spanText } from './format'

const TIME = 'text-sm whitespace-nowrap sm:text-base text-muted-foreground tabular-nums'
/** One line of the contents: the dish, its name, dots that lead to how long it takes. Without a picture the first letter stands there, as at the beginning of a chapter. */
function Entry({ m, query }: { m: Media; query: string }) {
  const guide = guideOf(m), time = guide && guideTime(guide), title = docTitle(m), src = useAnySrc(guide ? coverOf(guide) : hasPicture(m) ? m : undefined, 400)
  return (
    <button className="group flex w-full items-center gap-4 py-2 text-left [contain-intrinsic-size:auto_5rem] [content-visibility:auto] md:gap-5 md:py-2.5" onClick={() => openDocument(m, query)}>
      <span className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-(--guide-line) bg-(--guide-page) text-2xl font-medium text-(--guide-ink) md:size-16">
        {src ? <img src={src} alt="" draggable={false} className="size-full object-cover" /> : <span aria-hidden>{/[\p{L}\p{N}]/u.exec(title)?.[0].toUpperCase()}</span>}
        <UploadRing id={m.id} className="absolute top-1 right-1" />
      </span>
      <span className="relative min-w-0 flex-1 text-lg leading-snug">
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
    </button>
  )
}

/** Every recipe, by name, like the contents of a cookbook: whatever has a label for it. */
export function Recipes() {
  const { doc, user, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => recipes(), [media, texts, version])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => filteredMedia(doc, filter, all), [doc, filter, all, version])
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  const box = useRef<HTMLDivElement>(null)
  useKeptScroll(box, 'recipeScroll')
  return (
    <div className="absolute inset-0 bg-(--ground)">
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+var(--row-h,0px)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))] font-serif">
        {shown.length > 0 && (
          <div className="mx-auto max-w-2xl rounded-2xl border border-(--guide-line) bg-(--guide-paper) px-4 pt-8 pb-6 sm:px-10 sm:pt-12 sm:pb-10">
            <h1 className="mb-4 text-center text-3xl font-semibold tracking-tight text-(--guide-ink) sm:mb-6 sm:text-4xl">{tr('views.recipes')}</h1>
            <div aria-hidden className="mb-4 h-1 border-y border-(--guide-ink)/30 sm:mb-6" />
            {shown.map((m) => <Entry key={m.id} m={m} query={query} />)}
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
