import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { AddressPeople } from '@/components/AddressPeople'
import { AreaPage } from '@/components/AreaPage'
import { ConnectionEditor, MultiPanel } from '@/components/ConnectionEditor'
import { EventEditor } from '@/components/EventEditor'
import { EventPage } from '@/components/EventPage'
import { TaskPage } from '@/components/tasks/TaskPage'
import { TopicPage } from '@/components/facts/Topics'
import { HelpPage } from '@/components/Help'
import { LifePage } from '@/components/LifePage'
import { LanguagePeople } from '@/components/LanguagePeople'
import { OrgCategoryPage } from '@/components/OrgCategoryPage'
import { PlacePage } from '@/components/PlacePage'
import { PhotoDropArea } from '@/components/PhotoUpload'
import { PhotoPanel } from '@/components/photo/PhotoPanel'
import { PageHeader } from '@/components/SheetNav'
import { MarkPicked } from '@/components/ThingAvatar'
import { ThingEditor } from '@/components/ThingEditor'
import { SearchFade, TopFade } from '@/components/TopFade'
import { Ctx, useApp, type AppCtx, type Selection } from '@/context'
import { editedId, isFresh, startEditing, useEditing, useWide, Wide } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { getThing, isDeleted, kindOf } from '@/model/ops'
import { selectionKey, settled, useUi } from '@/state/ui'

/** What stands on the page or in the panel of a selection. */
export function SelectionBody({ selection: chosen }: { selection: Selection }) {
  const { doc } = useApp(), selection = settled(chosen, (id) => kindOf(getThing(doc, id)))
  switch (selection.kind) {
    case 'things':
      if (selection.ids.length === 1) return <ThingEditor key={selection.ids[0]} id={selection.ids[0]} />
      return (
        // everyone in it is chosen: rings would say nothing
        <MarkPicked value={false}>
          <MultiPanel ids={selection.ids} />
        </MarkPicked>
      )
    case 'pair':
      return <ConnectionEditor key={selection.a + selection.b} a={selection.a} b={selection.b} />
    case 'event':
      return <EventBody key={selection.id} id={selection.id} />
    case 'place':
      return <PlacePage key={selection.id} id={selection.id} />
    case 'orgCategory':
      return <OrgCategoryPage key={selection.id} id={selection.id} />
    case 'area':
      return <AreaPage id={selection.id} />
    case 'life':
      return <LifePage id={selection.id} of={selection.of} area={selection.area} />
    case 'photo':
      return <PhotoPanel key={selection.id} id={selection.id} />
    case 'adr':
      return <AddressPeople facet={selection.facet} parts={selection.parts} from={selection.from} />
    case 'lang':
      return <LanguagePeople tag={selection.tag} custom={selection.custom} from={selection.from} />
    case 'topic':
      return <TopicPage key={selection.id} id={selection.id} />
    case 'task':
      return <TaskPage key={selection.id} id={selection.id} />
    case 'help':
      return <HelpPage key={selection.id} id={selection.id} />
    case 'none':
      return null
  }
}

/** An event is looked at first, also in the panel; what was thrown away is brought back in its editor. */
function EventBody({ id }: { id: string }) {
  const { doc } = useApp(), wide = useWide(), editing = useEditing(id)
  if (wide) return <EventPage id={id} />
  if (editing || getThing(doc, id)?.get('deletedAt')) return <EventEditor id={id} />
  return (
    <div className="@container/page [--page-top:calc(var(--head)+0.75rem)]">
      <EventPage id={id} />
    </div>
  )
}

/** Takes files for the one person or organisation in it: a photo or a vCard. */
export function SelectionDrop({ selection, picks, className, children }: { selection: Selection; /** which part of the window it is, for choosing (picks.ts) */ picks: 'page' | 'panel'; className: string; children: ReactNode }) {
  const { doc } = useApp()
  const id = selection.kind === 'things' && selection.ids.length === 1 ? selection.ids[0] : undefined
  const t = id ? getThing(doc, id) : undefined
  return (
    <PhotoDropArea thing={t} contactId={t && !isDeleted(t) ? id : undefined} picks={picks} className={cn('flex flex-col', className)}>
      {children}
    </PhotoDropArea>
  )
}

/** Where each page was scrolled to, so going back returns to the same spot (like iOS). */
export const pageScroll = new Map<string, number>()
export function useSelectionScroll(key: string) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.scrollTop = pageScroll.get(key) ?? 0
    const onScroll = () => pageScroll.set(key, el.scrollTop)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [key])
  return ref
}

/**
 * A person, an organisation, an event, a place … big, over the view it was opened from. It is looked
 * at here; to edit a part of it the panel opens next to it for as long as that takes.
 */
export function PageView({ page }: { page: Selection }) {
  const app = useApp()
  const { doc, user, compact, select } = app
  useDocVersion(doc, { throttleMs: 150 })
  const before = useUi((u) => u.past.findLast((s) => !s.page || selectionKey(s.page) !== selectionKey(page))?.page), dir = useUi((u) => u.pageDir)
  const key = selectionKey(page)
  const ref = useSelectionScroll('page|' + key)
  // whoever was just added has nothing to look at yet
  const id = editedId(page)
  useEffect(() => {
    if (id && isFresh(doc, user, id)) startEditing(id, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const ctx = useMemo<AppCtx>(
    () => ({
      ...app,
      selection: page,
      history: before ? [before, page] : [page],
      // what is closed from inside is gone (deleted)
      select: (s) => (s.kind === 'none' ? useUi.getState().leave() : select(s)),
    }),
    [app, page, before, select],
  )
  return (
    <Ctx.Provider value={ctx}>
      <Wide.Provider value={true}>
        <SelectionDrop selection={page} picks="page" className="absolute! inset-0 bg-(--ground) pr-(--pane-r) pl-(--pane-l) transition-[padding] duration-200 [--ground:var(--muted)] [--head:calc(var(--safe-t)+3.75rem)]">
          {compact && <PageHeader page={page} className="pt-[calc(var(--safe-t)+0.5rem)] pr-(--edge-r) pb-2 pl-(--edge-l)" />}
          {!compact && <TopFade className="z-9 h-(--toolbar-top)" />}
          <SearchFade />
          <div
            key={key}
            ref={ref}
            className={cn('@container/page min-h-0 flex-1 animate-in overflow-y-auto overscroll-contain duration-300 ease-out fade-in-0', compact && 'scroll-pt-(--head) pt-(--head)', compact && (dir > 0 ? 'slide-in-from-right-16' : 'slide-in-from-left-16'))}
            data-page
            style={{ '--page-top': compact ? '0.75rem' : 'calc(var(--toolbar-top) + var(--row-h, 0px) + 1rem)' } as CSSProperties}
          >
            <div className={cn('mx-auto', compact ? 'pr-(--safe-r) pb-[calc(var(--edge-b)+5rem)] pl-(--safe-l)' : 'pt-(--page-top) pb-[calc(var(--edge-b)+5rem)]', page.kind === 'orgCategory' || page.kind === 'lang' || page.kind === 'topic' || page.kind === 'task' || page.kind === 'help' ? 'max-w-2xl' : page.kind === 'event' ? 'max-w-7xl' : 'max-w-5xl')}>
              <SelectionBody selection={page} />
            </div>
          </div>
        </SelectionDrop>
      </Wide.Provider>
    </Ctx.Provider>
  )
}
