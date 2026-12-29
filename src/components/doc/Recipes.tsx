import { tr } from '@/i18n'
import { useMemo, useRef } from 'react'
import { ChefHat } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { useDocVersion } from '@/hooks/useY'
import { docTitle, guideOf, recipes } from '@/model/documents'
import { guideTime, needsIn } from '@/model/guide'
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

/** The finished dish; without a picture of it, what goes in. */
function Card({ m, query }: { m: Media; query: string }) {
  const guide = guideOf(m), time = guide && guideTime(guide), src = useAnySrc(guide ? coverOf(guide) : hasPicture(m) ? m : undefined, 400)
  return (
    <button className="min-w-0 self-start text-left [content-visibility:auto] [contain-intrinsic-size:auto_14rem]" onClick={() => openDocument(m, query)}>
      <span className="relative block aspect-4/3 overflow-hidden rounded-xl border border-(--guide-line) bg-(--guide-paper)">
        {src ? (
          <img src={src} alt="" draggable={false} className="size-full object-cover" />
        ) : (
          <span className="absolute inset-0 overflow-hidden p-4 text-sm leading-relaxed text-muted-foreground [mask-image:linear-gradient(black_70%,transparent)]">{guide && needsIn(guide).flatMap((n) => n.names).join(', ')}</span>
        )}
        <UploadRing id={m.id} className="absolute top-2 right-2" />
      </span>
      <span className="mt-2 line-clamp-2 px-1 text-base leading-snug font-semibold break-words">{docTitle(m)}</span>
      {!!time && <span className="mt-0.5 block px-1 text-sm text-muted-foreground">{spanText(time)}</span>}
    </button>
  )
}

/** Every recipe, by name: whatever has the label for it. */
export function Recipes() {
  const { doc, user, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => recipes(), [media, texts])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => filteredMedia(doc, filter, all), [doc, filter, all, version])
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  const box = useRef<HTMLDivElement>(null)
  useKeptScroll(box, 'recipeScroll')
  return (
    <div className="absolute inset-0 bg-(--ground)">
      <h1 className="sr-only">{tr('views.recipes')}</h1>
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+var(--row-h,0px)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))] font-serif">
        <div className="mx-auto grid max-w-6xl grid-cols-[repeat(auto-fill,minmax(min(10rem,45%),1fr))] gap-x-4 gap-y-6 px-1 md:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] md:gap-x-6 md:gap-y-8">
          {shown.map((m) => <Card key={m.id} m={m} query={query} />)}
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
