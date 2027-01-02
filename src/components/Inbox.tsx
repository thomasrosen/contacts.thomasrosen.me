import { useMemo, useState } from 'react'
import { create } from 'zustand'
import { number, tr, type Key } from '@/i18n'
import { Bell, Building, CalendarClock, ChevronDown, Database, Files, FileText, Loader, MapPin, Merge, Network, ScanFace, ScanSearch, Trash, Undo, X, type IconType } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { stampText } from '@/i18n/when'
import { cn } from '@/lib/utils'
import { useAppUpdate } from '@/model/appUpdate'
import { spare } from '@/model/copies'
import { serverUpdateWaits } from '@/model/desktop'
import { duplicates, keepApart, SURE_PAIR } from '@/model/duplicates'
import { checkPapers, scanAllFaces, seeAll, stopFaceScan, stopPapers, stopSeeing, useFaceScan } from '@/model/faceScan'
import { answer, endsOf, pastItems, SORTS, type Item, type Past, type Sort } from '@/model/inbox'
import { useInbox } from '@/model/inboxHere'
import { useSignedOut } from '@/model/signedOut'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { displayName, getThing, kindOf, mergeThings, softDeleteThing, whoName } from '@/model/ops'
import { redundantOrgLinks } from '@/model/orgCleanup'
import { partSub, partTitle } from '@/model/placeLevels'
import { keptPlace, type KnownPart } from '@/model/placeParts'
import { mergePlaces, type Twins } from '@/model/placeTidy'
import { partsText, placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { dateHint } from '@/model/stacks'
import { useUi } from '@/state/ui'
import { cleanupTile } from './CleanupParts'
import { Segmented } from './calendar/segmented'
import { openDocument } from './doc/Documents'
import { DocThumb } from './doc/DocThumb'
import { DuplicateRow, percent } from './Duplicates'
import { Empty } from './Empty'
import { Group } from './Grouped'
import { IconButton } from './IconButton'
import { KnownKin, VagueKin, whyKnown } from './KinshipCleanup'
import { ListRow, RowText } from './ListRow'
import { DoubleOrgLink, VagueOrgLink } from './OrgCleanup'
import { PlaceRow } from './PlaceParts'
import { DropOriginal, OriginalRows } from './photo/Originals'
import { showPhoto } from './photo/open'
import { MediaCrop } from './photo/MediaView'
import { BetterDate } from './photo/StackGroup'
import { openServers } from './ServerSettings'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { SyncRow } from './SyncRow'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { UpdateGroup } from './Updates'

const useOpen = create<{ open: boolean }>(() => ({ open: false }))
export const openInbox = () => useOpen.setState({ open: true })
export const useInboxOpen = () => useOpen((s) => s.open)
const close = () => {
  // whoever saw the update here need not be asked again right away
  if (['ready', 'downloading'].includes(useAppUpdate.getState().phase) || serverUpdateWaits()) useAppUpdate.setState({ snoozed: true })
  useOpen.setState({ open: false })
}

const ABOUT: Record<Sort, { icon: IconType; title: Key }> = {
  double: { icon: Merge, title: 'duplicates.title' },
  kin: { icon: Network, title: 'settings.relatives' },
  org: { icon: Building, title: 'common.orgs' },
  place: { icon: MapPin, title: 'common.places' },
  copies: { icon: Files, title: 'inbox.same-files' },
  date: { icon: CalendarClock, title: 'inbox.better-date' },
}

/** Everything the app suggests to tidy up, in one list, and new versions on top. */
export function InboxDialog() {
  const { open } = useOpen()
  return (
    <SheetDialog open={open} onOpenChange={(o) => (o ? openInbox() : close())} label={tr('inbox.title')}>
      {open && <InboxPage />}
    </SheetDialog>
  )
}

const SHOWN = 50
function InboxPage() {
  const { doc, user } = useApp(), items = useInbox(), grouped = useUi((u) => u.inboxGrouped), [most, setMost] = useState(SHOWN)
  // a choice can be changed again as long as the window is open
  const [stay, setStay] = useState<Item[]>([])
  const all = useMemo(() => [...items, ...stay.filter((s) => !items.some((i) => i.key === s.key))].sort((a, b) => b.since - a.since), [items, stay])
  const say = (item: Item, how?: 'done' | 'skipped', keep = false) => {
    if (keep && !stay.some((s) => s.key === item.key)) setStay([...stay, item])
    answer(doc, user, item.key, how, item.since)
  }
  const card = (item: Item, bare?: boolean) => <InboxCard key={item.key} item={item} bare={bare} onAnswer={(how, keep) => say(item, how, keep)} />
  const twice = (sort: Sort) => items.filter((i) => i.sort === sort && i.twice)
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={close}>
            <X className="size-5" />
          </RoundButton>
        }
        title={tr('inbox.title')}
        help="tidy-up"
      />
      <div className="min-h-0 flex-1 overflow-y-auto pb-8">
        <SignedOutGroup />
        <UpdateGroup />
        {all.length > 1 && (
          <div className="mx-3 mb-4">
            <Segmented
              label={tr('inbox.order')}
              value={grouped ? 'sort' : 'date'}
              options={[
                { value: 'date', label: tr('inbox.by-date') },
                { value: 'sort', label: tr('inbox.by-sort') },
              ]}
              onChange={(v) => useUi.getState().set({ inboxGrouped: v === 'sort' })}
            />
          </div>
        )}
        <SureButton items={items} onDone={(done) => done.forEach((i) => say(i, 'done'))} />
        {grouped
          ? SORTS.map((sort) => {
              const some = all.filter((i) => i.sort === sort), double = twice(sort)
              return (
                some.length > 0 && (
                  <Group
                    key={sort}
                    bare
                    title={`${tr(ABOUT[sort].title)} (${number(some.length)})`}
                    action={
                      double.length > 1 && (
                        <button className="text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => doc.transact(() => double.forEach((i) => (softDeleteThing(doc, user, i.ids[0]), say(i, 'done'))))}>
                          {tr('inbox.remove-double', { n: number(double.length) })}
                        </button>
                      )
                    }
                  >
                    {some.slice(0, most).map((i) => card(i, true))}
                  </Group>
                )
              )
            })
          : all.length > 0 && (
              <Group bare>
                {all.slice(0, most).map((i) => card(i))}
              </Group>
            )}
        {all.length > most && (
          <Button variant="secondary" className="mx-3 mb-4 w-[calc(100%-1.5rem)]" onClick={() => setMost(most + SHOWN)}>
            {tr('common.show-more')}
          </Button>
        )}
        {!all.length && <Empty icon={Bell} title={tr('inbox.none')} className="py-10" />}
        <Group title={tr('common.photos')}>
          <SearchRows />
        </Group>
        <PastGroup />
      </div>
    </div>
  )
}

/** Servers nothing gets to until somebody says the password there once more: leads straight to that. Goes only by signing in. */
export function SignedOutGroup() {
  const all = useSignedOut()
  if (!all.length) return null
  return (
    <Group>
      {all.map((s) => (
        <SyncRow
          key={s.url}
          on={false}
          picture={<Database className="size-5" />}
          title={tr('servers.signed-out', { name: s.name })}
          sub={tr('servers.signed-out-about')}
          action={
            <Button
              size="sm"
              className="self-center"
              onClick={() => {
                close()
                openServers(s.url)
              }}
            >
              {tr('syncOverview.reconnect')}
            </Button>
          }
        />
      ))}
    </Group>
  )
}

/** One suggestion: what it is about and since when, what to do about it, and a button to never see it again. `bare`: under a heading that says what it is about. */
export function InboxCard({ item, bare, onAnswer }: { item: Item; bare?: boolean; /** `keep`: it stays to be seen for now */ onAnswer: (how?: 'done' | 'skipped', keep?: boolean) => void }) {
  const { icon: Icon, title } = ABOUT[item.sort]
  return (
    <div className={cleanupTile}>
      <div className="-mt-1 -mr-1 -mb-1 flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{[!bare && tr(title), stampText(item.since)].filter(Boolean).join(' · ')}</span>
        <IconButton title={tr('inbox.skip')} onClick={() => onAnswer('skipped')}>
          <X className="size-4" />
        </IconButton>
      </div>
      <Body item={item} onAnswer={onAnswer} />
    </div>
  )
}

function Body({ item, onAnswer }: Parameters<typeof InboxCard>[0]) {
  const { doc } = useApp(), done = () => onAnswer('done'), choice = (on: boolean) => onAnswer(on ? 'done' : undefined, true), [id] = item.ids
  if (item.sort === 'double') return item.double ? <DuplicateRow d={item.double} onDone={onAnswer} /> : null
  if (item.sort === 'kin') {
    const known = item.twice && whyKnown(doc, id)
    return known ? <KnownKin {...known} onDone={done} /> : <VagueKin linkId={id} onDone={choice} />
  }
  if (item.sort === 'org') {
    const double = item.twice && redundantOrgLinks(doc).find(({ l }) => l.id === id)
    return double ? <DoubleOrgLink {...double} onDone={done} /> : <VagueOrgLink linkId={id} onDone={choice} />
  }
  if (item.sort === 'place') return item.twins ? <PlaceTwins twins={item.twins} onDone={done} /> : <LonelyPlace id={id} onDone={done} />
  if (item.sort === 'copies') return <SameFiles id={id} onDone={done} />
  return <OtherDate ids={item.ids} onDone={done} />
}

/** Two spellings of probably one place: whichever is kept, the addresses in the other are written like it from then on. */
function PlaceTwins({ twins: { keep, other }, onDone }: { twins: Twins; onDone: () => void }) {
  const { doc, user, select } = useApp()
  const row = ({ part, n }: KnownPart) => (
    <PlaceRow place={keptPlace(doc, part)} title={partTitle(part)} sub={[partSub(part), tr('placeCategories.n-addresses', { n })].filter(Boolean).join(' · ')} onOpen={() => select({ kind: 'adr', facet: part.facet, parts: part.parts })} />
  )
  const merge = (from: KnownPart, into: KnownPart) => {
    mergePlaces(doc, user, from.part, into.part)
    onDone()
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">{tr('inbox.places-same')}</p>
      <div className="-mx-3 divide-y border-y">
        {row(keep)}
        {row(other)}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" className="max-w-full" onClick={() => merge(keep, other)}>
          <span className="truncate">{tr('inbox.place-keep', { name: partTitle(other.part) })}</span>
        </Button>
        <Button size="sm" className="max-w-full" onClick={() => merge(other, keep)}>
          <Merge /> <span className="truncate">{tr('inbox.place-keep', { name: partTitle(keep.part) })}</span>
        </Button>
      </div>
    </>
  )
}

/** A place something is kept about that no address lies in any more. */
function LonelyPlace({ id, onDone }: { id: string; onDone: () => void }) {
  const { doc, user } = useApp(), t = getThing(doc, id)
  if (!t) return null
  const place = placeInfo(doc, id, t)
  return (
    <>
      <div className="-mx-3 border-y">
        <PlaceRow place={place} sub={[partsText(place.parts), tr('inbox.place-empty')].filter((x) => x && x !== placeTitle(place)).join(' · ')} />
      </div>
      <Button
        size="sm"
        variant="secondary"
        className="justify-self-end"
        onClick={() => {
          softDeleteThing(doc, user, id)
          onDone()
        }}
      >
        <Trash /> {tr('common.delete')}
      </Button>
    </>
  )
}

/** One file with several originals: which one can go. */
function SameFiles({ id, onDone }: { id: string; onDone: () => void }) {
  useMediaVersion()
  const m = mediaOf(id), least = m && spare(m), [asking, setAsking] = useState(false)
  if (!m || !least) return null
  return (
    <>
      <button className="flex min-w-0 items-center gap-3 text-left" title={tr('common.open')} onClick={() => openDocument(m)}>
        <DocThumb m={m} className="size-14 shrink-0 overflow-hidden rounded-lg" />
        <RowText title={m.props.title || m.name} sub={tr('originals.same-about')} wrap />
      </button>
      <div className="-mx-3 divide-y border-y">
        <OriginalRows m={m} />
      </div>
      <Button size="sm" variant="secondary" className="max-w-full justify-self-end" onClick={() => setAsking(true)}>
        <Trash /> <span className="truncate">{tr('originals.delete', { name: least.name })}</span>
      </Button>
      {asking && <DropOriginal m={m} original={least} onClose={() => setAsking(false)} onDone={onDone} />}
    </>
  )
}

function OtherDate({ ids: [id, from], onDone }: { ids: string[]; onDone: () => void }) {
  useMediaVersion()
  const m = mediaOf(id), other = mediaOf(from), hint = m && other && dateHint(m, [m, other])
  if (!m || !hint) return null
  return (
    <>
      <button className="flex min-w-0 items-center gap-3 px-3 text-left" title={tr('photoPanel.show-photo')} onClick={() => showPhoto(id, { list: [id] })}>
        <MediaCrop m={m} size={44} className="size-11 shrink-0 rounded-lg" />
        <RowText title={m.props.title || m.name} sub={tr('inbox.date-about')} wrap />
      </button>
      <BetterDate m={m} hint={hint} onShow={() => showPhoto(from, { list: [from, id] })} onDone={onDone} />
    </>
  )
}

/** Merges all that are surely the same at once, after asking. */
function SureButton({ items, onDone }: { items: Item[]; onDone: (done: Item[]) => void }) {
  const { doc, user } = useApp(), [asking, setAsking] = useState(false), sure = items.filter((i) => i.double && i.double.score >= SURE_PAIR)
  if (sure.length < 2) return null
  return (
    <>
      <Button variant="secondary" className="mx-3 mb-4 w-[calc(100%-1.5rem)]" onClick={() => setAsking(true)}>
        <Merge /> {tr('duplicates.merge-sure', { n: number(sure.length) })}
      </Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr('duplicates.merge-sure-title')}</DialogTitle>
            <DialogDescription>{tr('duplicates.merge-sure-about', { x: percent(SURE_PAIR) })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {tr('common.cancel')}
            </Button>
            <Button
              onClick={() => {
                for (const i of sure) mergeThings(doc, user, i.ids)
                setAsking(false)
                onDone(sure)
              }}
            >
              {tr('duplicates.merge-sure', { n: number(sure.length) })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Looks for people, for what is on them and written there, and for documents in all photos; shows how far it is, a click stops it. */
function SearchRows() {
  const { run, see, papers } = useFaceScan()
  const row = (Icon: IconType, title: Key, now: typeof run, start: () => void, stop: () => void) => (
    <ListRow className="py-2.5" title={now ? tr('settings.stop') : undefined} onClick={now ? stop : start}>
      {now ? <Loader className="size-5 animate-spin text-muted-foreground" /> : <Icon className="size-5 text-muted-foreground" />}
      <RowText title={tr(title)} />
      {now && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {now.done}/{now.total}
        </span>
      )}
    </ListRow>
  )
  return (
    <>
      {row(ScanFace, 'settings.find-persons', run, scanAllFaces, stopFaceScan)}
      {row(ScanSearch, 'settings.find-content', see, seeAll, stopSeeing)}
      {row(FileText, 'settings.check-documents', papers, checkPapers, stopPapers)}
    </>
  )
}

/** What somebody skipped or did: nothing of it is ever deleted. */
function PastGroup() {
  const { doc } = useApp(), [open, setOpen] = useState(false), [most, setMost] = useState(SHOWN)
  useDocVersion(doc)
  const past = pastItems(doc)
  // said before there were notifications: nobody knows any more who it was
  const apart = open ? duplicates(doc).apart.filter((d) => !past.some((p) => p.sort === 'double' && d.ids.every((id) => p.ids.includes(id)))).map((d): Past => ({ key: `double:${[...d.ids].sort().join('|')}`, sort: 'double', ids: d.ids, since: 0, how: 'skipped' })) : []
  const all = [...past, ...apart]
  return (
    <Group>
      <ListRow className="py-2.5" onClick={() => setOpen(!open)} aria-expanded={open}>
        <RowText title={tr('inbox.past')} />
        <ChevronDown className={cn('size-4 text-muted-foreground', open && 'rotate-180')} />
      </ListRow>
      {open && all.slice(0, most).map((p) => <PastRow key={p.key} p={p} />)}
      {open && !all.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('inbox.past-none')}</p>}
      {open && all.length > most && (
        <ListRow className="py-2.5" onClick={() => setMost(most + SHOWN)}>
          <RowText title={tr('common.show-more')} />
        </ListRow>
      )}
    </Group>
  )
}

function PastRow({ p }: { p: Past }) {
  const { doc, user } = useApp(), Icon = ABOUT[p.sort].icon
  const nameOf = (id: string) => (kindOf(getThing(doc, id)) === KIND.place ? placeTitle(placeInfo(doc, id)) : displayName(getThing(doc, id)))
  const names = [...new Set([...endsOf(doc, p.ids).map(nameOf), ...p.ids.slice(0, 1).map((id) => mediaOf(id)?.props.title || mediaOf(id)?.name)])].filter(Boolean).join(', ')
  const back = () => {
    if (p.sort === 'double') keepApart(doc, p.ids, false)
    answer(doc, user, p.key, undefined, p.since || Date.now())
  }
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <Icon className="size-5 shrink-0 text-muted-foreground" />
      <RowText title={names || tr(ABOUT[p.sort].title)} sub={[tr(p.how === 'done' ? 'inbox.done' : 'inbox.skipped'), p.by && whoName(doc, p.by), p.at && stampText(p.at)].filter(Boolean).join(' · ')} wrap />
      {p.how === 'skipped' && (
        <IconButton title={tr('inbox.bring-back')} onClick={back}>
          <Undo className="size-4" />
        </IconButton>
      )}
    </div>
  )
}
