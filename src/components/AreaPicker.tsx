import { Fragment, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { Check, Plus } from '@/components/icons'
import { areaName } from '@/model/areaNames'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuCheckboxItem, MenuGroup, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { sayNote } from '@/hooks/useAreas'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { areasIn } from '@/model/areas/list'
import { mayChangeFile, mayTakeFileOut } from '@/model/areas/files'
import { mayWrite } from '@/model/areas/rights'
import { NotYours } from '@/model/areas/takeOut'
import { addThingToArea, addToArea, areasForNew, areasOf, areasOfEntry, displayName, meanAreas, getThing, areasWithOwn, mayLeaveArea, mayTakeOutOf, mayTakeThingOutOf, mayThingLeaveArea, linksInto, takeOutOfArea, takeOutWithLinks } from '@/model/ops'
import { areasOfFile, type Media, type MediaPatch } from '@/model/media'
import { bringMedia, knownMedia, mayPatch, patchMedia, useMediaVersion } from '@/model/mediaStore'
import { entryOf, idOf, thingOf, type Entry } from '@/model/picks'
import type { YProp, YThing } from '@/model/schema'
import { openAreas } from './Areas'
import { AreaLine, AreaName, readNote, RightIcon } from './AreaLine'
import { AreaSign } from './AreaSign'
import { ListRow, RowText } from './ListRow'

/*
 * The sign of the areas something is in, next to it. A tap opens the choice: every area whoever looks is in,
 * with a tick at those it is in. Ticking adds it there, unticking takes it out. It always stays in one.
 */

type Choice = {
  /** the areas it is in */
  areas: string[]
  add: (area: string) => void
  takeOut: (area: string) => void
  /** whether whoever looks may take it out of an area it is in (out of its last one nobody can) */
  mayTakeOut: (area: string) => boolean
  /** false: whoever looks can only read it, and so can not add it anywhere */
  mayAdd?: boolean
  /** what all of it is, when that is more than the one line it stands at */
  about?: string
  /** stands above the areas: what goes along */
  along?: ReactNode
  size?: 'sm' | 'md'
  className?: string
}

/** Nothing is shown to somebody who is in one area only: there is nothing to tell apart. */
export function AreaPicker({ areas, add, takeOut, mayTakeOut, mayAdd = true, about, along, size = 'sm', className }: Choice) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const mine = areasIn(doc)
  if (mine.length < 2) return null
  const inIt = mine.filter((a) => areas.includes(a.id)), names = inIt.map((a) => areaName(doc, a, user)).join(' · ')
  const tried = (f: () => void) => {
    try {
      f()
    } catch (err) {
      if (!(err instanceof NotYours)) throw err
      sayNote(err.what)
    }
  }
  // what stands in the way of unticking
  const why = !mayAdd ? tr('areas.note-read') : inIt.some((a) => !mayTakeOut(a.id)) ? tr('areas.note-entry') : inIt.length < 2 ? tr('areas.pick-last') : ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={tr('areas.pick', { names })}
        title={tr('areas.pick', { names })}
        className={cn('-m-1 inline-flex shrink-0 items-center justify-center rounded-sm p-1 align-middle opacity-80 hover:bg-muted hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none', className)}
        onClick={(e) => e.stopPropagation()}
      >
        <AreaSign colors={inIt.map((a) => a.color)} size={size} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {along}
        <MenuGroup>
          <MenuLabel>{about ?? tr('areas.title')}</MenuLabel>
          {mine.map((a) => {
            const on = areas.includes(a.id)
            return (
              <MenuCheckboxItem key={a.id} checked={on} disabled={on ? inIt.length < 2 || !mayTakeOut(a.id) : !mayAdd || !mayWrite(doc, a.id)} closeOnClick={false} onCheckedChange={(next) => tried(() => (next ? add(a.id) : takeOut(a.id)))}>
                <AreaLine area={a} note={readNote(a)} />
              </MenuCheckboxItem>
            )
          })}
        </MenuGroup>
        {why && <p className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{why}</p>}
        <MenuSeparator />
        <MenuItem onClick={() => openAreas('new')}>
          <Plus /> {tr('areas.add')}
        </MenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}


/** The areas of one entry: a phone number, a date, a note. */
export function EntryAreas({ prop, className }: { prop: YProp | undefined; className?: string }) {
  const { doc, user } = useApp(), thing = prop && thingOf(prop), id = prop ? idOf(prop) : ''
  if (!thing || !id || prop?.get('deletedAt')) return null
  return (
    <AreaPicker
      areas={areasOfEntry(thing, id)}
      add={(area) => addToArea(doc as Y.Doc, user, thing, id, area)}
      takeOut={(area) => takeOutOfArea(doc as Y.Doc, user, thing, id, area)}
      mayTakeOut={(area) => mayTakeOutOf(thing, id, area)}
      className={className}
    />
  )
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
    const next = areasForNew(thing), mean = (areas: string[]) => (meanAreas(thing, areas), again((n) => n + 1))
    return <AreaPicker areas={next} add={(area) => mean([...next, area])} takeOut={(area) => mean(next.filter((a) => a !== area))} mayTakeOut={() => true} about={tr('areas.pick-new')} size={size} className={className} />
  }
  return (
    <AreaPicker
      areas={areasOf(thing)}
      add={(area) => void putIntoArea(doc, user, area, { ids: [idOf(thing)], links }).catch(refusedOr)}
      takeOut={(area) => takeOutWithLinks(doc, user, [idOf(thing)], area)}
      mayTakeOut={(area) => mayTakeThingOutOf(thing, area)}
      along={<LinksAlong ids={[idOf(thing)]} on={links} change={setLinks} />}
      about={about ?? tr('areas.pick-all', { name: displayName(thing) })}
      size={size}
      className={className}
    />
  )
}

/** What goes into an area: things by their ids, photos and files, single entries, and whether connections go along. */
export type Into = { ids?: string[]; files?: string[]; entries?: Entry[]; links?: boolean }
const refusedOr = (err: unknown) => sayNote(err instanceof NotYours ? err.what : 'failed')

/** Whether the connections go along, too: ticked at first. Only there if there is one that could. */
function LinksAlong({ ids, on, change }: { ids: string[]; on: boolean; change: (on: boolean) => void }) {
  const { doc } = useApp(), into = linksInto(doc, ids)
  if (!into('').length && !areasIn(doc).some((a) => mayWrite(doc, a.id) && into(a.id).length)) return null
  return (
    <>
      <MenuCheckboxItem checked={on} closeOnClick={false} onCheckedChange={change}>
        <span className="grid leading-tight">
          <span>{tr('areas.links-along')}</span>
          <span className="text-xs text-muted-foreground pointer-coarse:text-sm">{tr('areas.links-along-about')}</span>
        </span>
      </MenuCheckboxItem>
      <MenuSeparator />
    </>
  )
}

/** So many photos and files are asked for at once. */
const PART = 500
/** `links`: the connections, too, wherever both ends are in the area then (`linksInto`). Photos and files that are not in memory are brought here first; what is only to be read stays where it is. */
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

/** The other way round: out of an area, as far as whoever looks may, and never out of the last one. Connections there go with those they belong to. */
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

/** One of the chosen things, for the menu: the areas it is in, and whether it can leave one of them. */
type Chosen = { areas: string[]; leaves: (area: string) => boolean }

/**
 * In the menu of one or several chosen things: the areas of all that is entered about them, or a new one. A tick
 * says that all of them are in it; taking it away takes them out again. Where only some of them are in, ticking
 * brings the others along, so those that are in can be taken out by an item of its own.
 */
export function AreasMenu({ ids = [], files: fileIds = [], entries: given = [] }: { ids?: string[]; /** photos and files */ files?: string[]; /** single entries: a phone number, a date */ entries?: Entry[] }) {
  const { doc } = useApp()
  useMediaVersion()
  const things = ids.map((id) => getThing(doc, id)).filter((t): t is YThing => !!t), entries = given.filter((e) => entryOf(doc, e))
  // what is only to be read stays where it is; what is not in memory is looked at when it is its turn
  const files = fileIds.filter((id) => ((m) => !m || (!m.deletedAt && mayPatch(m)))(knownMedia(id))), known = files.flatMap((id) => knownMedia(id) ?? [])
  if (!things.length && !files.length && !entries.length) return null
  const chosen: Chosen[] = [
    ...things.map((t) => ({ areas: areasOf(t), leaves: (a: string) => mayThingLeaveArea(t, a) })),
    ...entries.map((e) => ((t) => ({ areas: areasOfEntry(t, e.prop), leaves: (a: string) => mayLeaveArea(t, e.prop, a) }))(getThing(doc, e.thing)!)),
    ...known.map((m) => ({ areas: areasOfFile(m), leaves: (a: string) => mayFileLeave(doc, m, a) })),
  ]
  const there = new Set(chosen.flatMap((c) => c.areas))
  return (
    <MenuSub>
      <MenuSubTrigger>
        <AreaSign colors={areasIn(doc).filter((a) => there.has(a.id)).map((a) => a.color)} size="md" /> {tr('areas.title')}
      </MenuSubTrigger>
      <MenuSubContent className="w-64">
        <AreaItems into={{ ids, files, entries }} things={things} chosen={chosen} all={known.length === files.length} />
      </MenuSubContent>
    </MenuSub>
  )
}

/** What is in that menu. `all`: false while some of the photos are not in memory, so nobody can say where all of them are. */
function AreaItems({ into, things, chosen, all }: { into: Into; things: YThing[]; chosen: Chosen[]; all: boolean }) {
  const { doc, user } = useApp(), [links, setLinks] = useState(true), ids = into.ids ?? []
  const missing = linksInto(doc, ids), rows = areasIn(doc).map((a) => {
    const here = chosen.filter((c) => c.areas.includes(a.id)), going = here.filter((c) => c.leaves(a.id))
    const some = here.length > 0 && here.length < chosen.length, full = all && here.length === chosen.length
    // all of them are there, but not every connection that would go along
    const lacks = full && links && missing(a.id).length > 0
    return { a, here, going, on: full && !lacks, note: some && all ? tr('areas.some-in', { n: here.length, all: chosen.length }) : lacks ? tr('areas.links-missing') : undefined }
  })
  const stuck = rows.flatMap((r) => r.here.filter((c) => !r.going.includes(c)))
  const why = stuck.some((c) => c.areas.length < 2) ? tr('areas.pick-last') : stuck.length ? tr('areas.note-entry') : ''
  const loses = things.some((t) => areasOf(t).length > 1 && areasWithOwn(t).some((a) => mayThingLeaveArea(t, a)))
  const add = (area: string) => void putIntoArea(doc, user, area, { ...into, links }).catch(refusedOr), out = (area: string) => void takeFromArea(doc, user, area, into).catch(refusedOr)
  return (
    <>
      <LinksAlong ids={ids} on={links} change={setLinks} />
      {rows.map(({ a, going, on, note }) => (
        <Fragment key={a.id}>
          <MenuCheckboxItem checked={on} disabled={on ? !going.length : !mayWrite(doc, a.id)} closeOnClick={false} onCheckedChange={(next) => (next ? add(a.id) : out(a.id))}>
            <AreaLine area={a} note={readNote(a) ?? note} />
          </MenuCheckboxItem>
          {!on && going.length > 0 && (
            <MenuItem className="pl-7 text-muted-foreground" closeOnClick={false} onClick={() => out(a.id)}>
              {tr('areas.take-out')}
            </MenuItem>
          )}
        </Fragment>
      ))}
      {[why, loses && tr('areas.only-there')].map((text) => text && <p key={text} className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{text}</p>)}
      {rows.length > 0 && <MenuSeparator />}
      <MenuItem onClick={() => openAreas('new', { ...into, links })}>
        <Plus /> {tr('areas.add-new')}
      </MenuItem>
    </>
  )
}

/** The areas of a photo or file. */
export function MediaAreas({ media: m, size = 'md', className }: { media: Media; size?: 'sm' | 'md'; className?: string }) {
  const { doc, user } = useApp()
  useMediaVersion()
  if (m.deletedAt) return null
  const may = mayChangeFile(doc, m), change = (areas: MediaPatch['areas']) => patchMedia(m.id, { by: user, areas })
  return <AreaPicker areas={areasOfFile(m)} add={(area) => change({ add: [area] })} takeOut={(area) => change({ out: [area] })} mayAdd={may} mayTakeOut={(area) => may && mayTakeFileOut(doc, m, area)} size={size} className={className} />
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
  return areasIn(doc).map((a) => {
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
