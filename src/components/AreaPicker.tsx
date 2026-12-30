import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { Check, Link, Plus } from '@/components/icons'
import { areaName } from '@/model/areaNames'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuCheckboxItem, MenuGroup, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { sayNote } from '@/hooks/useAreas'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { clicked, tickOf, type Draft, type Item } from '@/model/areas/choice'
import { areasToPick } from '@/model/areas/content'
import { areasIn } from '@/model/areas/list'
import { mayChangeFile, mayTakeFileOut } from '@/model/areas/files'
import { mayWrite } from '@/model/areas/rights'
import { NotYours } from '@/model/areas/takeOut'
import { addThingToArea, addToArea, areasForNew, areasOf, areasOfEntry, areasOfName, displayName, isShell, kindOf, meanAreas, getThing, mayLeaveArea, mayTakeOutOf, mayTakeThingOutOf, mayThingLeaveArea, linksInto, takeOutOfArea, takeOutWithLinks } from '@/model/ops'
import { areasOfFile, type Media } from '@/model/media'
import { bringMedia, fileAreas, knownMedia, mayPatch, patchMedia, useMediaVersion } from '@/model/mediaStore'
import { entryOf, idOf, thingOf, type Entry } from '@/model/picks'
import { KIND, type YProp, type YThing } from '@/model/schema'
import { openAreas } from './Areas'
import { AreaLine, AreaName, readNote, RightIcon } from './AreaLine'
import { AreaSign } from './AreaSign'
import { MenuHelp } from './Help'
import { ListRow, RowText } from './ListRow'

/*
 * The sign of the areas something is in, next to it. A tap opens the choice: every area there is to choose from,
 * with a tick at those it is in. Ticking adds it there, unticking takes it out. It always stays in one.
 */

/** Clicks are done when so long nobody has clicked again: until then it can be changed back without anybody seeing anything. */
const WAIT = 1000

/**
 * One line to tick for each area. What is clicked stands there at once and is done a moment later, or when the
 * menu closes. `apply` gets the areas to add to, and those to take out of after that.
 */
function AreaRows({ chosen, all = true, links, open = true, apply }: { chosen: Item[]; /** false as soon as the menu begins to close, where that is known: it is still to be seen for a moment, and something may be typed by then */ open?: boolean; /** whether connections go along: what was clicked before that changed is done as it was then */ links?: boolean; /** false: there are more of them than are known here */ all?: boolean; apply: (add: string[], out: string[]) => void | Promise<unknown> }) {
  const { doc } = useApp(), [drafts, setDrafts] = useState<Draft[]>([])
  const mine = areasToPick(doc, fileAreas()), ids = mine.map((a) => a.id)
  const now = useRef({ drafts, links, apply, done: drafts })
  const run = useCallback(() => {
    const { drafts: all, apply, done } = now.current, some = all.filter((d) => !done.includes(d))
    if (!some.length) return
    now.current.done = all
    const of = (way: Draft['way']) => some.filter((d) => d.way === way).map((d) => d.area)
    // they are no drafts any more once it is so
    const gone = () => setDrafts((now) => now.filter((d) => !some.includes(d)))
    void Promise.resolve(apply(of('in'), of('out'))).then(gone, (err) => (gone(), refusedOr(err)))
  }, [])
  useLayoutEffect(() => {
    if (now.current.links !== links) run()
    Object.assign(now.current, { drafts, links, apply })
  })
  useLayoutEffect(() => void (open || run()), [open, run])
  useEffect(() => {
    if (!drafts.length) return
    const timer = setTimeout(run, WAIT)
    return () => clearTimeout(timer)
  }, [drafts, run])
  useEffect(() => {
    addEventListener('pagehide', run)
    return () => (removeEventListener('pagehide', run), run())
  }, [run])
  return mine.map((a) => {
    const is = tickOf(chosen, drafts, a.id, all), next = mayWrite(doc, a.id) || is !== 'none' ? clicked(chosen, drafts, a.id, ids, all) : undefined
    // to read somewhere is not enough to add something there
    const may = !!next && (mayWrite(doc, a.id) || !next.some((d) => d.area === a.id && d.way === 'in'))
    return (
      <MenuCheckboxItem key={a.id} checked={is === 'all'} mixed={is === 'some'} disabled={!may} closeOnClick={false} onCheckedChange={() => next && setDrafts(next)}>
        <AreaLine area={a} note={readNote(a)} />
      </MenuCheckboxItem>
    )
  })
}

type Choice = {
  item: Item
  /** adds it to areas, and then takes it out of others */
  apply: (add: string[], out: string[]) => void | Promise<unknown>
  /** what all of it is, when that is more than the one line it stands at */
  about?: string
  /** stands below the areas: what goes along, and whether it does */
  along?: ReactNode
  links?: boolean
  /** the document that explains it */
  help?: string
  size?: 'sm' | 'md'
  className?: string
}

/** Nothing is shown to somebody who has one area only: there is nothing to tell apart. */
export function AreaPicker({ item, apply, about, links, along, help = 'area-entries', size = 'sm', className }: Choice) {
  const { doc, user } = useApp(), [open, setOpen] = useState(false)
  useDocVersion(doc)
  const mine = areasToPick(doc, fileAreas())
  if (mine.length < 2) return null
  const inIt = mine.filter((a) => item.areas.includes(a.id) || item.part?.includes(a.id)), names = inIt.map((a) => areaName(doc, a, user)).join(' · ')
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={tr('areas.pick', { names })}
        title={tr('areas.pick', { names })}
        className={cn('-m-1 inline-flex shrink-0 items-center justify-center rounded-sm p-1 align-middle opacity-80 hover:bg-muted hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none', className)}
        onClick={(e) => e.stopPropagation()}
      >
        <AreaSign colors={inIt.map((a) => a.color)} size={size} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <MenuGroup>
          <MenuLabel>{about ?? tr('areas.title')}</MenuLabel>
          <AreaRows chosen={[item]} links={links} open={open} apply={apply} />
        </MenuGroup>
        <MenuSeparator />
        {along}
        <MenuItem onClick={() => openAreas('new')}>
          <Plus /> {tr('areas.add')}
        </MenuItem>
        <MenuHelp id={help} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The areas of one entry: a phone number, a date, a note. */
export function EntryAreas({ prop, className }: { prop: YProp | undefined; className?: string }) {
  const { doc, user } = useApp(), thing = prop && thingOf(prop), id = prop ? idOf(prop) : ''
  if (!thing || !id || prop?.get('deletedAt')) return null
  const entries = [{ thing: idOf(thing), prop: id }]
  return <AreaPicker item={entryItem(thing, id)} apply={(add, out) => change(doc, user, add, out, { entries })} className={className} />
}

/** Only the sign, in a row that is a button itself: the areas of everything that is entered about somebody or something. */
export function ThingSign({ thing, size = 'sm', className }: { thing: YThing | undefined; size?: 'sm' | 'md'; className?: string }) {
  const { doc } = useApp()
  useDocVersion(doc)
  const mine = areasIn(doc), there = thing ? areasOf(thing) : []
  const colors = mine.filter((a) => there.includes(a.id)).map((a) => a.color)
  return mine.length < 2 || !colors.length ? null : <AreaSign colors={colors} size={size} className={className} />
}

/** The areas of everything that is entered about somebody or something. */
export function ThingAreas({ thing, about, size = 'md', className }: { thing: YThing | undefined; /** what it is, where it has no name of its own: a connection, a fact */ about?: string; size?: 'sm' | 'md'; className?: string }) {
  const { doc, user } = useApp(), [, again] = useState(0), [links, setLinks] = useState(true)
  if (!thing) return null
  // nothing entered yet: where its first entries will go, which can still be changed
  if (!areasOf(thing).length && !thing.get('deletedAt')) {
    const apply = (add: string[], out: string[]) => {
      // something was entered while the menu was open
      if (areasOf(thing).length) return change(doc, user, add, out, { ids: [idOf(thing)] })
      meanAreas(thing, [...areasForNew(thing), ...add].filter((a) => !out.includes(a)))
      again((n) => n + 1)
    }
    return <AreaPicker item={{ areas: areasForNew(thing), mayTakeOut: () => true }} apply={apply} about={tr('areas.pick-new')} size={size} className={className} />
  }
  const ids = [idOf(thing)]
  return (
    <AreaPicker
      item={thingItem(thing)}
      apply={(add, out) => change(doc, user, add, out, { ids, links })}
      links={links}
      along={<LinksAlong ids={ids} on={links} change={setLinks} />}
      about={about ?? tr('areas.pick-all', { name: displayName(thing) })}
      help={kindOf(thing) === KIND.link ? 'area-links' : undefined}
      size={size}
      className={className}
    />
  )
}

const thingItem = (t: YThing): Item => {
  const areas = areasOfName(t)
  return { areas, part: areasOf(t).filter((a) => !areas.includes(a)), mayTakeOut: (a) => mayTakeThingOutOf(t, a) }
}
const entryItem = (t: YThing, id: string): Item => ({ areas: areasOfEntry(t, id), mayTakeOut: (a) => mayTakeOutOf(t, id, a) })
const fileItem = (doc: Y.Doc, m: Media): Item => ({ areas: areasOfFile(m), mayAdd: mayChangeFile(doc, m), mayTakeOut: (a) => mayChangeFile(doc, m) && mayTakeFileOut(doc, m, a) })

/** What goes into an area: things by their ids, photos and files, single entries, and whether connections go along. */
export type Into = { ids?: string[]; files?: string[]; entries?: Entry[]; links?: boolean }
const refusedOr = (err: unknown) => sayNote(err instanceof NotYours ? err.what : 'failed')

/** Whether the connections go along, too: ticked at first. Only there if there is one that could. */
function LinksAlong({ ids, on, change }: { ids: string[]; on: boolean; change: (on: boolean) => void }) {
  const { doc } = useApp()
  if (!linksInto(doc, ids)('').length) return null
  return (
    <MenuCheckboxItem checked={on} closeOnClick={false} onCheckedChange={change}>
      <Link /> {tr('areas.links-along')}
    </MenuCheckboxItem>
  )
}

/** So many photos and files are asked for at once. */
const PART = 500
/** `links`: all their connections, too (`linksInto`). Photos and files that are not in memory are brought here first; what is only to be read stays where it is. */
export async function putIntoArea(doc: Y.Doc, user: string, area: string, { ids = [], files = [], entries = [], links = false }: Into) {
  // one that is only to be read does not keep the others from going there
  let no: NotYours | undefined
  const tried = (f: () => void) => {
    try {
      f()
    } catch (err) {
      if (!(err instanceof NotYours)) throw err
      no = err
    }
  }
  const along = links ? linksInto(doc, ids)(area) : []
  doc.transact(() => {
    for (const id of ids) if (getThing(doc, id)) tried(() => addThingToArea(doc, user, getThing(doc, id)!, area))
    for (const l of along) tried(() => addThingToArea(doc, user, l.t, area))
    for (const e of entries) if (entryOf(doc, e)) tried(() => addToArea(doc, user, getThing(doc, e.thing)!, e.prop, area))
  })
  for (let i = 0; i < files.length; i += PART) {
    const some = files.slice(i, i + PART)
    await bringMedia(some)
    for (const id of some) {
      const m = knownMedia(id)
      if (m && !m.deletedAt && mayPatch(m) && !areasOfFile(m).includes(area)) patchMedia(id, { by: user, areas: { add: [area] } }, true)
    }
  }
  if (no) throw no
}

/** The other way round: out of an area, as far as whoever looks may, and never out of the last one. A connection leaves with the last of its ends there. */
async function takeFromArea(doc: Y.Doc, user: string, area: string, { ids = [], files = [], entries = [] }: Into) {
  const going = ids.filter((id) => ((t) => t && mayThingLeaveArea(t, area))(getThing(doc, id)))
  doc.transact(() => {
    if (going.length) takeOutWithLinks(doc, user, going, area)
    for (const e of entries) if (entryOf(doc, e) && mayLeaveArea(getThing(doc, e.thing), e.prop, area)) takeOutOfArea(doc, user, getThing(doc, e.thing)!, e.prop, area)
  })
  for (let i = 0; i < files.length; i += PART) {
    const some = files.slice(i, i + PART)
    await bringMedia(some)
    for (const id of some) {
      const m = knownMedia(id)
      if (m && !m.deletedAt && mayFileLeave(doc, m, area)) patchMedia(id, { by: user, areas: { out: [area] } }, true)
    }
  }
}
const mayFileLeave = (doc: Y.Doc, m: Media, area: string) => areasOfFile(m).includes(area) && areasOfFile(m).length > 1 && mayChangeFile(doc, m) && mayTakeFileOut(doc, m, area)

/** Added first, then taken out: so something can move from its only area to another one. */
async function change(doc: Y.Doc, user: string, add: string[], out: string[], into: Into) {
  let no: unknown
  for (const [areas, way] of [[add, putIntoArea], [out, takeFromArea]] as const) for (const area of areas) await way(doc, user, area, into).catch((err) => (no = err))
  if (no) throw no
}

/**
 * In the menu of one or several chosen things: the areas of all that is entered about them, or a new one. A tick
 * says that all of them are in it, a dash that some are. A click adds all of them or takes all of them out.
 */
export function AreasMenu({ ids: given = [], files: fileIds = [], entries: some = [] }: { ids?: string[]; /** photos and files */ files?: string[]; /** single entries: a phone number, a date */ entries?: Entry[] }) {
  const { doc } = useApp()
  useMediaVersion()
  // who is only the empty end of a connection has nothing that could be put anywhere
  const ids = given.filter((id) => getThing(doc, id) && !isShell(getThing(doc, id))), entries = some.filter((e) => entryOf(doc, e))
  // what is only to be read stays where it is; what is not in memory is looked at when it is its turn
  const files = fileIds.filter((id) => ((m) => !m || (!m.deletedAt && mayPatch(m)))(knownMedia(id))), known = files.flatMap((id) => knownMedia(id) ?? [])
  if (!ids.length && !files.length && !entries.length) return null
  const chosen = [...ids.map((id) => thingItem(getThing(doc, id)!)), ...entries.map((e) => entryItem(getThing(doc, e.thing)!, e.prop)), ...known.map((m) => fileItem(doc, m))]
  const there = new Set(chosen.flatMap((c) => [...c.areas, ...(c.part ?? [])]))
  return (
    <MenuSub>
      <MenuSubTrigger>
        <AreaSign colors={areasIn(doc).filter((a) => there.has(a.id)).map((a) => a.color)} size="md" /> {tr('areas.title')}
      </MenuSubTrigger>
      <MenuSubContent className="w-64">
        <AreaItems key={[...ids, ...files, ...entries.map((e) => e.prop)].join()} into={{ ids, files, entries }} chosen={chosen} all={known.length === files.length} />
      </MenuSubContent>
    </MenuSub>
  )
}

/** What is in that menu. `all`: false while some of the photos are not in memory, so nobody can say where all of them are. */
function AreaItems({ into, chosen, all }: { into: Into; chosen: Item[]; all: boolean }) {
  const { doc, user } = useApp(), [links, setLinks] = useState(true)
  return (
    <>
      <AreaRows chosen={chosen} all={all} links={links} apply={(add, out) => change(doc, user, add, out, { ...into, links })} />
      <MenuSeparator />
      <LinksAlong ids={into.ids ?? []} on={links} change={setLinks} />
      <MenuItem onClick={() => openAreas('new', { ...into, links })}>
        <Plus /> {tr('areas.add-new')}
      </MenuItem>
      <MenuHelp id={into.ids?.length || into.entries?.length ? 'area-entries' : 'area-files'} />
    </>
  )
}

/** The areas of a photo or file. */
export function MediaAreas({ media: m, size = 'md', className }: { media: Media; size?: 'sm' | 'md'; className?: string }) {
  const { doc, user } = useApp()
  useMediaVersion()
  if (m.deletedAt) return null
  return <AreaPicker item={fileItem(doc, m)} apply={(add, out) => patchMedia(m.id, { by: user, areas: { add, out } })} help="area-files" size={size} className={className} />
}

/**
 * For the tiles of a grid: the colours of the areas a photo or file is in, for its sign. Nothing where whoever
 * looks is in one area only. Changed where the photo or file is open.
 */
export function useFileSigns(): ((m: Media) => string[]) | undefined {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 500 })
  const mine = areasIn(doc)
  return mine.length < 2 ? undefined : (m) => mine.filter((a) => areasOfFile(m).includes(a.id)).map((a) => a.color)
}

/** Lines to tick in a `Group`: the areas something new goes to. Those whoever looks only reads are listed, too, and can not be ticked. One always stays ticked. */
export function AreaTicks({ value, onChange }: { value: string[]; onChange: (areas: string[]) => void }) {
  const { doc } = useApp()
  useDocVersion(doc)
  return areasToPick(doc, fileAreas()).map((a) => {
    const on = value.includes(a.id), may = mayWrite(doc, a.id)
    return (
      <ListRow key={a.id} role="checkbox" aria-checked={on} disabled={!may || (on && value.length < 2)} className="min-h-11" onClick={() => onChange(on ? value.filter((x) => x !== a.id) : [...value, a.id])}>
        <AreaSign colors={[a.color]} size="md" />
        <RowText title={<AreaName area={a} />} sub={readNote(a)} />
        {a.right && <RightIcon right={a.right} />}
        <Check className={cn('size-4.5 shrink-0 text-primary', !on && 'invisible')} />
      </ListRow>
    )
  })
}
