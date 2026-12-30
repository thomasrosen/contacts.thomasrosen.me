import { ThingAreas } from './AreaPicker'
import { wordText } from '@/model/words'
import { locale, tr } from '@/i18n'
import { Notice } from '@/components/Notice'
import { ChevronDown, ChevronRight, Download, History, Link as LinkIcon, Mail, MessageCircle, Phone, Star, Trash, Tree, Undo, Upload } from '@/components/icons'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { generationName, personInTree } from '@/model/familyTree'
import { useUi } from '@/state/ui'
import {
  fieldsFor,
  ORG_ADDABLE,
  ORG_LIST_KEYS,
  ORG_QUICK_ADD,
  PERSON_ADDABLE,
  PERSON_LEGACY_KEYS,
  PERSON_LIST_ALWAYS,
  PERSON_LIST_KEYS,
  PERSON_NAME_ALWAYS,
  PERSON_NAME_KEYS,
  PERSON_QUICK_ADD,
  type FieldDef,
} from '@/model/fields'
import {
  addProp,
  categoryOf,
  displayName,
  endKindOf,
  getThing,
  isPlaceLink,
  kindOf,
  linkEnded,
  linkLabel,
  linkOf,
  linksOf,
  liveSocialServices,
  personSubInfo,
  propEnded,
  propsOf,
  propValue,
  setCore,
  setLinkCategory,
  linkPeriodKey,
  softDeleteThing,
  sortByPeriod,
  val,
  whoName,
  type Link,
  dateVal,
} from '@/model/ops'
import type { AddressMatch } from '@/model/addressSearch'
import { aboutThing } from '@/model/listFind'
import { oldTitle, type OldKey } from '@/model/cardNote'
import { addressesByOrg } from '@/model/places'
import { isLead, orgSubInfo } from '@/model/orgTree'
import { getRoots, KIND, type YProp, type YThing } from '@/model/schema'
import { byTogether, sortPeople, togetherWith } from '@/model/together'
import { download, fileSafe } from '@/lib/download'
import { exportVCards } from '@/model/vcard'
import { cn } from '@/lib/utils'
import { CategoryPicker } from './Categories'
import { LinkMark } from './Mark'
import { NameSources } from './Sources'
import { Column, Columns, Hero, titleClass, wideTitleClass } from './Columns'
import { AddressRow } from './AddressRow'
import { MarkTile } from './PlaceParts'
import { LifeGroup } from './LifePage'
import { labelKey, personLabels } from '@/model/places'
import { LinkSummary } from './LinkSummary'
import { LanguageGroups } from './LanguageRow'
import { comparePeriods, periodSortKey, totalSpan } from '@/model/period'
import { EditThing, hasPeriod, PropRow } from './Fields'
import { Notes } from './Notes'
import { AddRow, AddRowContent, addRowClass, Group, ReadOnly, useReadOnly } from './Grouped'
import { FindGroup } from './ListFind'
import { pageIs, startEditing, useEditing, useWide } from '@/hooks/useEditing'
import { HistoryDialog } from './PersonDialogs'
import { usePhotoUpload } from './PhotoUpload'
import { IdentitySwitch, identityPhoto, useIdentity } from './Identities'
import { MediaCrop } from './photo/MediaView'
import { FactsSection } from './facts/FactsGroup'
import { PhotoStrip, useThingPhotos } from './photo/PhotoStrip'
import { entriesOf, type Entry } from './PersonActions'
import { choosePhotoAlone, isPinned, profileMedia } from '@/model/profilePhoto'
import { useAlsoOn } from '@/model/mediaMany'
import { mediaOf, mediaWith, useMediaVersion } from '@/model/mediaStore'
import { EventsGroup } from './EventRow'
import { ExperienceGroup } from './Experience'
import { FieldIcon } from './fieldIcons'
import { ConnectionAddDialog } from './ConnectionAdd'
import { byPerson, PersonRow } from './AddressPeople'
import { OrgCategoriesRow } from './OrgCategories'
import { OrgDetails } from './OrgDetails'
import { DissolvedRoles, OrgLinksGroup, ParentMemberships } from './OrgStructure'
import { OwnDates } from './OwnDates'
import { PeopleSortButton } from './SortButton'
import { RelevantPeople } from './RelevantPeople'
import { pickedRing, ThingAvatar, usePicked } from './ThingAvatar'
import { readVCards, type ImportRequest } from '@/model/vcardImport'
import { ContactImport } from './VCardImport'
import { DocumentsGroup } from './doc/DocumentsGroup'
import { UsageFooter } from './Usage'

type Layout = { nameKeys: string[]; nameAlways: string[]; listKeys: string[]; listAlways: string[]; addable: string[][]; quickAdd: string[] }
const LAYOUTS: Record<string, Layout> = {
  person: { nameKeys: PERSON_NAME_KEYS, nameAlways: PERSON_NAME_ALWAYS, listKeys: PERSON_LIST_KEYS, listAlways: PERSON_LIST_ALWAYS, addable: PERSON_ADDABLE, quickAdd: PERSON_QUICK_ADD },
  org: { nameKeys: ['name'], nameAlways: ['name'], listKeys: ORG_LIST_KEYS, listAlways: [], addable: ORG_ADDABLE, quickAdd: ORG_QUICK_ADD },
}
/** Label a new entry starts with: the first suggestion; for social media the first template. */
const firstLabel = (doc: Y.Doc, def: FieldDef) => (def.key === 'social' ? liveSocialServices(doc)[0]?.label : def.optionalLabel ? undefined : def.labels?.[0])
/** fields whose rows carry a small fixed caption instead of an editable label */
const CAPTIONED = (def: FieldDef) => !def.labels

function NameGroup({ thing, layout, fields, lastAdded }: { thing: YThing; layout: Layout; fields: Record<string, FieldDef>; lastAdded: string | null }) {
  const rows: ReactNode[] = []
  const read = useReadOnly()
  // a removable row (e.g. "Zweiter Vorname") has a remove button in front: indent the others the
  // same, so all names start in one line; the caption sits tiny above the value, not beside it
  const indent = layout.nameKeys.some((key) => propsOf(thing, key).length > (layout.nameAlways.includes(key) ? 1 : 0))
  for (const key of layout.nameKeys) {
    const def = fields[key]
    const props = propsOf(thing, key)
    const always = layout.nameAlways.includes(key)
    // the name itself stands above already
    if (read && (always || key === 'name')) continue
    if (!props.length && always) rows.push(<PropRow key={`${key}-0`} thing={thing} def={def} fixedLabel={def.label} captionAbove indent={indent} removable={false} />)
    props.forEach(([id, p], i) =>
      rows.push(
        <PropRow
          key={i === 0 ? `${key}-0` : id}
          thing={thing}
          def={def}
          propId={id}
          prop={p}
          fixedLabel={def.label}
          captionAbove
          indent={indent}
          removable={!always || i > 0}
          autoFocus={id === lastAdded}
        />,
      ),
    )
  }
  return rows.length ? <Group>{rows}</Group> : null
}

/** More places with the same label than this are one row until it is opened. */
const FOLD_FROM = 5
const PAGE = 30
/** One row for what is folded up: what it is, how many, and an arrow. */
function FoldRow({ icon, label, count, open, onClick }: { icon?: ReactNode; label: string; count: string; open: boolean; onClick: () => void }) {
  return (
    <button className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50" aria-expanded={open} onClick={onClick}>
      {icon}
      <span className={cn('min-w-0 flex-1 truncate', icon ? 'font-medium' : 'text-muted-foreground')}>{label}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      <ChevronDown className={cn('size-4 text-muted-foreground transition', open && 'rotate-180')} />
    </button>
  )
}
function FoldedPlaces({ label, props, id, thing, def }: { label: string; props: [string, YProp][]; id: string; thing: YThing; def: FieldDef }) {
  const { doc } = useApp()
  const [shown, setShown] = useState(0)
  const mark = personLabels(doc).find((l) => l.key === labelKey(label))?.mark ?? ''
  return (
    <>
      <FoldRow icon={<MarkTile mark={mark} size={28} />} label={wordText(doc, label)} count={tr('common.n-places', { n: props.length.toLocaleString(locale) })} open={shown > 0} onClick={() => setShown(shown ? 0 : PAGE)} />
      {props.slice(0, shown).map(([pid, p]) => (
        <AddressRow key={pid} thingId={id} thing={thing} def={def} propId={pid} prop={p} removable />
      ))}
      {shown > 0 && shown < props.length && (
        <button className="w-full px-3 py-2.5 text-center text-sm text-primary hover:bg-muted/50" onClick={() => setShown(shown + PAGE)}>
          {tr('common.show-more')}
        </button>
      )}
    </>
  )
}

export function ListGroup({ id, thing, def, always, lastAdded, onAdd }: { id: string; thing: YThing; def: FieldDef; always: boolean; lastAdded: string | null; onAdd: (id: string) => void }) {
  const { doc, user } = useApp()
  const read = useReadOnly()
  const [showOld, setShowOld] = useState(false)
  // while it is edited, what ends just now stays where it is instead of jumping away while the date is typed
  const ended = () => propsOf(thing, def.key).flatMap(([pid, p]) => (propEnded(p) ? [pid] : []))
  const [before, setBefore] = useState(() => ({ id, read, ended: ended() }))
  if (before.id !== id || before.read !== read) {
    setBefore({ id, read, ended: ended() })
    if (before.id !== id) setShowOld(false)
  }
  const isOld = (pid: string, p: YProp) => hasPeriod(def) && propEnded(p) && (read || before.ended.includes(pid))
  let props = propsOf(thing, def.key)
  if (PERSON_LEGACY_KEYS.includes(def.key)) props = props.filter(([, p]) => propValue(p).trim()) // only show old values
  // places newest first (ongoing, then by end and start); undated ones keep their order at the end
  if (def.key === 'adr') {
    const key = (p: YProp) => periodSortKey(String(p.get('start') ?? ''), String(p.get('end') ?? ''))
    props = props.map((e, i) => ({ e, i, k: key(e[1]) })).sort((a, b) => comparePeriods(a.k, b.k) || a.i - b.i).map((x) => x.e)
  }
  if (read) props = props.filter(([, p]) => propValue(p).trim() || def.key === 'adr')
  if (!props.length && (!always || read)) return null
  const fixed = CAPTIONED(def) ? def.label : undefined
  const old = props.filter(([pid, p]) => isOld(pid, p))
  if (old.length) props = props.filter((e) => !old.includes(e))
  const row = ([pid, p]: [string, YProp], key = pid) => <PropRow key={key} thing={thing} def={def} propId={pid} prop={p} fixedLabel={fixed} removable autoFocus={pid === lastAdded} />
  // places they visited or would like to go to can be hundreds: folded up, by label
  const folded = new Map<string, [string, YProp][]>()
  if (def.key === 'adr') {
    for (const e of props) if (e[0] !== lastAdded && isPlaceLink(doc, e[1])) folded.set(String(e[1].get('label')).trim(), [...(folded.get(String(e[1].get('label')).trim()) ?? []), e])
    for (const [label, list] of folded) if (list.length <= FOLD_FROM) folded.delete(label)
    const inside = new Set([...folded.values()].flatMap((l) => l.map(([pid]) => pid)))
    props = props.filter(([pid]) => !inside.has(pid))
  }
  return (
    <Group>
      {!props.length && !folded.size && !old.length && <PropRow key={`${def.key}-0`} thing={thing} def={def} fixedLabel={fixed} removable={false} defaultLabel={firstLabel(doc, def)} />}
      {def.key === 'lang' && <LanguageGroups thingId={id} thing={thing} def={def} props={props} lastAdded={lastAdded} />}
      {def.key !== 'lang' &&
        props.map(([pid, p], i) =>
          def.key === 'adr' ? (
            <AddressRow key={pid} thingId={id} thing={thing} def={def} propId={pid} prop={p} removable autoFocus={pid === lastAdded} />
          ) : (
            row([pid, p], i === 0 ? `${def.key}-0` : pid)
          ),
        )}
      {[...folded].map(([label, list]) => (
        <FoldedPlaces key={label} label={label} props={list} id={id} thing={thing} def={def} />
      ))}
      {old.length > 0 && <FoldRow label={oldTitle(def.key as OldKey)} count={old.length.toLocaleString(locale)} open={showOld} onClick={() => setShowOld(!showOld)} />}
      {showOld && old.map((e) => row(e))}
      {/* every filled group carries its own plus row at its end */}
      {(props.length > 0 || folded.size > 0 || old.length > 0) && !PERSON_LEGACY_KEYS.includes(def.key) && (
        <AddRow label={def.label} ariaLabel={tr('thing.add-named', { label: def.label })} onClick={() => onAdd(addProp(doc, user, thing, def.key, { label: firstLabel(doc, def) }))} />
      )}
    </Group>
  )
}

/**
 * Connections to people, shown like the contact list (avatar, name, category badges, role and
 * period). On a person only people are listed – organisations have their own list (Experience).
 */
function ConnectionsGroup({ id, thing }: { id: string; thing: YThing }) {
  const { doc, select, clickThing } = useApp()
  const [adding, setAdding] = useState(false)
  const leads = (links: Link[]) => kindOf(thing) === KIND.org && links.some((l) => isLead(doc, l) && !linkEnded(l))
  const byOther = new Map<string, Link[]>()
  for (const l of linksOf(doc, id)) {
    const other = l.from === id ? l.to : l.from
    if (kindOf(getThing(doc, other)) !== KIND.person) continue
    byOther.set(other, [...(byOther.get(other) ?? []), l])
  }
  // whom a person has most to do with first; the same much, and in an organisation: newest
  // connection first (ongoing on top), undated ones after, then by name
  const isOrg = kindOf(thing) === KIND.org, alsoOn = useAlsoOn(doc, id)
  const closer = isOrg ? () => 0 : byTogether(doc, id, togetherWith(doc, id, mediaWith(doc, id), alsoOn), [...byOther.keys()])
  const sort = useUi((u) => u.connectionSort)
  const byCloseness = [...byOther.entries()]
    .map(([other, links]) => ({ other, links: sortByPeriod(links), name: displayName(getThing(doc, other)) }))
    // in an organisation, who leads it comes first
    .sort((a, b) => Number(leads(b.links)) - Number(leads(a.links)) || closer(a.other, b.other) || comparePeriods(linkPeriodKey(a.links[0]), linkPeriodKey(b.links[0])) || a.name.localeCompare(b.name, locale))
  const others = isOrg ? byCloseness : sortPeople(byCloseness, sort, (o) => o.name)
  // who has the organisation among their addresses: was there, lived there, would like to go
  const visitors = isOrg ? byPerson((addressesByOrg(doc).get(id) ?? []).filter((e) => kindOf(e.t) === KIND.person)) : []
  const count = new Set([...others.map((o) => o.other), ...visitors.map((ms) => ms[0].id)]).size
  if (useReadOnly() && !count && !personInTree(doc, id, useUi.getState().treeOptions)) return null
  const row = ({ other, links, name }: (typeof others)[number]) => {
    const ot = getThing(doc, other)
    const sub = personSubInfo(doc, other, ot)
    const open = () => select({ kind: 'pair', a: id, b: other })
    const span = links.length > 1 ? totalSpan(links.map((l) => ({ start: dateVal(l.t, 'start'), end: dateVal(l.t, 'end') }))) : ''
    return (
      <div key={other} data-person-menu={other} className={cn('flex gap-3 px-3 py-2 hover:bg-muted/50', links.length === 1 && 'items-center')}>
        <button className="h-fit shrink-0 transition hover:scale-110" onClick={() => clickThing(other, false)} title={tr('common.open')}>
          <ThingAvatar thing={ot} size={36} />
        </button>
        <div className="min-w-0 flex-1">
          <button className="block w-full min-w-0 text-left" onClick={open}>
            <span className="block truncate text-sm font-medium">{name}</span>
            {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
            {links.length === 1 ? <LinkSummary l={links[0]} id={id} /> : span && <span className="block truncate text-xs text-muted-foreground">{span}</span>}
          </button>
          {links.length > 1 && (
            // several connections to one person: a small timeline, each dot in its connection's colour
            <ol className="mt-1.5">
              {links.map((l, i) => (
                <li key={l.id} className="relative pb-2 pl-4 last:pb-0">
                  <LinkMark c={{ color: categoryOf(doc, l.category).color, icon: '' }} className="absolute top-2 left-0 size-2" />
                  {i < links.length - 1 && <span className="absolute top-[18px] bottom-0 left-[3.5px] w-px bg-border" />}
                  <span className="flex items-center gap-2">
                    <button className="block min-w-0 flex-1 text-left" onClick={open}>
                      <LinkSummary l={l} id={id} dot={false} />
                    </button>
                    <ThingAreas thing={l.t} about={tr('common.connection')} size="sm" />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        {links.length === 1 && <ThingAreas thing={links[0].t} about={tr('common.connection')} size="sm" />}
      </div>
    )
  }
  // who is both stands there twice, once for each
  const items: ({ other: string; links: Link[]; name: string; at?: undefined } | { other: string; at: AddressMatch[] })[] = [...others, ...visitors.map((at) => ({ other: at[0].id, at }))]
  const about = (x: (typeof items)[number]) => {
    const it = aboutThing(doc, x.other)
    if (x.at) return it
    const kinds = x.links.map((l) => linkLabel(categoryOf(doc, l.category), l, id))
    return { text: [it.text, ...kinds.map((k) => k.text), ...x.links.map((l) => wordText(doc, val(l.t, 'role')))].join('\n'), facets: [...kinds.map((k) => ({ of: 'links', key: k.text, label: k.text, color: k.color })), ...it.facets] }
  }
  return (
    <FindGroup title={`${isOrg ? tr('common.persons') : tr('common.connections')} (${count})`} sort={!isOrg && others.length > 1 && <PeopleSortButton list="connectionSort" />} items={items} about={about} rows={(found, finding) => (<>
      {!isOrg && !finding && <TreeRow id={id} />}
      {found.map((x) => (x.at ? <PersonRow key={`address-${x.other}`} matches={x.at} where={false} onOpen={() => clickThing(x.other, false)} /> : row(x)))}
    </>)}>
      <AddRow label={tr('common.person-add')} onClick={() => setAdding(true)} />
      <ConnectionAddDialog ends={[id, ['person']]} open={adding} onOpenChange={setAdding} />
    </FindGroup>
  )
}

/** Part of a family: jump to the person in the family tree, with their generation there. */
function TreeRow({ id }: { id: string }) {
  const { doc, openTree } = useApp()
  const opts = useUi((u) => u.treeOptions)
  const inTree = personInTree(doc, id, opts)
  if (!inTree) return null
  return (
    <button className={cn(addRowClass, 'py-2')} onClick={() => openTree(id)}>
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#0a84ff] text-white">
        <Tree className="size-3.5" bold />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block">{tr('thing.view-in-tree')}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {inTree.family.name}
          {inTree.generations > 1 && ` · ${tr('treeScene.generation-n', { gen: generationName(inTree.gen) })}`}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

function ActionButton({ icon, label, onClick, active }: { icon: ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button className="group flex w-16 flex-col items-center gap-1 text-2xs text-muted-foreground hover:text-foreground" onClick={onClick}>
      <span className={cn('flex size-10 items-center justify-center rounded-full bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10 transition group-hover:scale-110 group-hover:shadow-sm', active && 'text-amber-500')}>{icon}</span>
      {label}
    </button>
  )
}

const reachClass = 'group flex w-16 flex-col items-center gap-1 text-2xs text-muted-foreground hover:text-foreground'

/** Message, call, mail: one number is used right away, several are offered with their labels. */
function Reach({ label, icon: Icon, entries }: { label: string; icon: typeof Phone; entries: Entry[] }) {
  const face = (
    <>
      <span className="flex size-10 items-center justify-center rounded-full bg-background text-primary shadow-xs ring-1 ring-black/5 transition group-hover:scale-110 group-hover:shadow-sm dark:ring-white/10">
        <Icon className="size-4" />
      </span>
      {label}
    </>
  )
  if (entries.length === 1)
    return (
      <a className={reachClass} href={entries[0].href} title={entries[0].value}>
        {face}
      </a>
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={reachClass}>{face}</DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-64">
        {entries.map((e, i) => (
          <MenuItem key={i} render={<a href={e.href} />}>
            <span className="min-w-0 flex-1">
              {e.label && <span className="block text-xs text-muted-foreground">{e.label}</span>}
              <span className="block truncate">{e.value}</span>
            </span>
          </MenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Shown on a person just created from another one's connections: how they are connected, and the way back. */
function OriginBanner({ id, origin }: { id: string; origin: { id: string; link: string } }) {
  const { doc, user, select } = useApp()
  const from = getThing(doc, origin.id)
  const link = getThing(doc, origin.link)
  if (!from || !link || link.get('deletedAt')) return null
  const fromName = (kindOf(from) === KIND.person && val(from, 'givenName')) || displayName(from)
  // e.g. a child added in the family tree is connected to both parents at once
  const others = linksOf(doc, id).map((l) => (l.from === id ? l.to : l.from)).filter((x) => x !== origin.id && kindOf(getThing(doc, x)) === KIND.person)
  return (
    <Group>
      <div className="grid gap-2 px-3 py-2.5 text-sm">
        <p className="text-muted-foreground">{tr('thing.created-linked', { x: [origin.id, ...new Set(others)].map((x) => displayName(getThing(doc, x))).join(', ').replace(/, ([^,]*)$/, ' und $1') })}</p>
        <CategoryPicker
          className="w-full"
          ends={[endKindOf(getThing(doc, val(link, 'from'))), endKindOf(getThing(doc, val(link, 'to')))]}
          value={val(link, 'category')}
          onChange={(cat) => setLinkCategory(doc, user, linkOf(origin.link, link), cat)}
        />
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <button className="font-medium text-primary hover:underline" onClick={() => select({ kind: 'things', ids: [origin.id] })}>
            {tr('common.back-to-from', { fromName })}
          </button>
          <button className="text-muted-foreground hover:underline" onClick={() => select({ kind: 'pair', a: origin.id, b: val(link, 'from') === origin.id ? val(link, 'to') : val(link, 'from') })}>
            {tr('thing.role-period')}
          </button>
        </div>
      </div>
    </Group>
  )
}

export function ThingEditor({ id }: { id: string }) {
  const { doc, user, select, clickThing, selection } = useApp()
  const picked = usePicked(id), wide = useWide()
  const origin = !wide && selection.kind === 'things' && selection.ids.length === 1 && selection.ids[0] === id ? selection.origin : undefined
  const { core } = getRoots(doc)
  const t = getThing(doc, id)
  const [lastAdded, setLastAdded] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [orgOpen, setOrgOpen] = useState(false)
  /** the organisation a loose connection is being added to */
  const [addingLoose, setAddingLoose] = useState<string | null>(null)
  const vcfRef = useRef<HTMLInputElement>(null)
  const [importReq, setImportReq] = useState<ImportRequest | null>(null)
  const [importNote, setImportNote] = useState('')
  const photoUpload = usePhotoUpload(t)
  const editing = useEditing(id)
  const openPhotos = useThingPhotos(id)
  const identity = useIdentity(id)
  useMediaVersion()
  useEffect(() => {
    if (!importNote) return
    const timer = setTimeout(() => setImportNote(''), 6000)
    return () => clearTimeout(timer)
  }, [importNote])
  if (!t) return <p className="p-4 text-sm text-muted-foreground">{tr('common.not-found')}</p>
  const kind = kindOf(t) === KIND.org ? KIND.org : KIND.person
  const isOrg = kind === KIND.org
  const layout = LAYOUTS[kind]
  const fields = fieldsFor(kind)
  const deleted = !!t.get('deletedAt')
  const mergedInto = t.get('mergedInto') as string | undefined
  const name = displayName(t)
  const face = wide ? 128 : 96
  // before the old pictures have moved into the library there is nothing to open yet
  const other = identity.as ? identityPhoto(doc, id, identity.as) : undefined
  const hero = other?.m.id ?? mediaOf(profileMedia(t) ?? '')?.id
  const reach = [
    { label: tr('common.message'), icon: MessageCircle, entries: isOrg ? [] : entriesOf(doc, id, 'tel', 'sms') },
    { label: tr('common.call'), icon: Phone, entries: entriesOf(doc, id, 'tel', 'tel') },
    { label: tr('common.email'), icon: Mail, entries: entriesOf(doc, id, 'email', 'mailto') },
  ].filter((r) => r.entries.length)
  const sub = isOrg ? orgSubInfo(doc, id, t, false) : personSubInfo(doc, id, t)
  const quickAdd = layout.quickAdd.filter((key) => !propsOf(t, key).length)
  const add = (key: string) => setLastAdded(addProp(doc, user, t, key, { label: firstLabel(doc, fields[key]) }))

  return (
    <ReadOnly value={!editing}>
    <EditThing value={deleted ? null : () => startEditing(id, wide)}>
    <div className="pb-8">
      <Hero
        below={<PhotoStrip id={id} as={identity.as} className={wide ? 'mt-5' : 'mt-3'} />}
        picture={
          <>
        <button
          className={cn('transition hover:scale-105 hover:brightness-95 active:scale-95', isOrg ? 'rounded-[22%]' : 'rounded-full', picked && cn(pickedRing, 'outline-offset-4'))}
          data-person-menu={id}
          data-media={hero}
          onClick={(e) => (hero ? openPhotos(hero, e.currentTarget, identity.as) : photoUpload.pick())}
          title={hero ? tr('common.photo-open') : isOrg ? tr('thing.logo-upload') : tr('thing.photo-upload')}
        >
          {other ? <MediaCrop m={other.m} shape={other.at} size={face} className={cn('rounded-full shadow-sm', wide ? 'size-32' : 'size-24')} /> : <ThingAvatar thing={t} size={face} className={cn(!isOrg && 'shadow-sm')} mark={false} />}
        </button>
        {editing && (
          <button className="rounded-md px-2 py-0.5 text-xs font-medium text-primary transition hover:bg-black/5 disabled:opacity-60 dark:hover:bg-white/10" onClick={photoUpload.pick} disabled={photoUpload.busy}>
            {photoUpload.busy ? tr('thing.uploading') : isOrg ? tr('thing.logo-upload') : tr('thing.photo-upload')}
          </button>
        )}
        {editing && !isOrg && hero && isPinned(t) && (
          <button className="rounded-md px-2 py-0.5 text-xs font-medium text-primary transition hover:bg-black/5 dark:hover:bg-white/10" onClick={() => void choosePhotoAlone(doc, id)}>
            {tr('thing.pick-automatically')}
          </button>
        )}
        {photoUpload.fileInput}
        {photoUpload.error && <p className="text-xs text-destructive">{photoUpload.error}</p>}
          </>
        }
      >
        <h2 className={wide ? wideTitleClass : titleClass}>
          {name}
          <NameSources thing={t} fields={(isOrg ? ['name'] : layout.nameAlways).flatMap((key) => propsOf(t, key).map(([, p]): [string, YProp] => [fields[key].label, p]))} />
          <ThingAreas thing={t} className="ml-2" />
        </h2>
        {sub && <p className="line-clamp-2 text-sm text-muted-foreground" title={sub}>{sub}</p>}
        <OrgCategoriesRow thing={t} />
        {identity.as !== undefined && <IdentitySwitch id={id} names={identity.names} as={identity.as} onChange={identity.setAs} />}
        {(editing || deleted || reach.length > 0) && (
          <div className={cn('mt-3 flex gap-1 sm:gap-2', wide && '@2xl/page:-ml-3')}>
            {!editing && !deleted && reach.map((r) => <Reach key={r.label} {...r} />)}
            {editing && (
              <>
                <ActionButton icon={<Download className="size-4" />} label={tr('thing.vcard')} onClick={() => download(`${fileSafe(name)}.vcf`, exportVCards(doc, [id]), 'text/vcard')} />
                {!deleted && <ActionButton icon={<Upload className="size-4" />} label={tr('thing.import')} onClick={() => vcfRef.current?.click()} />}
                <ActionButton icon={<History className="size-4" />} label={tr('common.history')} onClick={() => setHistoryOpen(true)} />
                {!isOrg && (
                  <ActionButton icon={<Star filled={core.has(id)} className="size-4" />} label={tr('thing.core')} active={core.has(id)} onClick={() => setCore(doc, id, !core.has(id))} />
                )}
              </>
            )}
            {deleted ? (
              <ActionButton icon={<Undo className="size-4" />} label={tr('common.back')} onClick={() => softDeleteThing(doc, user, id, false)} />
            ) : (
              editing && (
                <ActionButton
                  icon={<Trash className="size-4" />}
                  label={tr('common.delete')}
                  onClick={() => {
                    softDeleteThing(doc, user, id)
                    if (pageIs(id)) useUi.getState().leave()
                    else select({ kind: 'none' })
                  }}
                />
              )
            )}
          </div>
        )}
        {importNote && <p className="mt-2 text-xs text-muted-foreground">{importNote}</p>}
        <input
          ref={vcfRef}
          type="file"
          accept=".vcf,.vcard,text/vcard,text/x-vcard"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const req = await readVCards(doc, [f])
            if (typeof req === 'string') setImportNote(req)
            else setImportReq(req)
          }}
        />
      </Hero>

      {deleted && (
        <Notice tone="danger" className="mx-3 mb-4">
          {mergedInto ? (
            <>
              {tr('thing.merged-into')}{' '}
              <button className="font-medium underline" onClick={() => clickThing(mergedInto, false)}>
                {displayName(getThing(doc, mergedInto))}
              </button>
              .
            </>
          ) : (
            <>{tr('thing.in-trash-by', { t: whoName(doc, t.get('deletedBy')) })}</>
          )}
        </Notice>
      )}

      {origin && <OriginBanner id={id} origin={origin} />}
      {origin && !isOrg && <ParentMemberships person={id} org={origin.id} />}
      {!deleted && !editing && <FactsSection on={[id]} />}
      <Columns>
      <Column>
      <NameGroup thing={t} layout={layout} fields={fields} lastAdded={lastAdded} />
      {isOrg && <OrgDetails thing={t} />}
      {layout.listKeys.map((key) =>
        key === 'date' ? (
          <Fragment key={key}>
            <OwnDates thing={t} def={fields[key]} lastAdded={lastAdded} />
            {isOrg && <DissolvedRoles key={id} id={id} />}
          </Fragment>
        ) : key === 'adr' && !isOrg && !editing ? (
          <LifeGroup key={key} id={id} thing={t} />
        ) : (
          <ListGroup key={key} id={id} thing={t} def={fields[key]} always={layout.listAlways.includes(key)} lastAdded={lastAdded} onAdd={setLastAdded} />
        ),
      )}

      <Notes thing={t} placeholder={isOrg ? undefined : tr('thing.how-we-met')} />

      {/* quick adds only for kinds not yet filled (a filled one has its plus row under its own
          group), followed by the menu for all other fields */}
      {editing && <Group>
        {quickAdd.map((key) => (
          <AddRow key={key} label={fields[key].label} onClick={() => add(key)} />
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger className={addRowClass}>
            <AddRowContent label={tr('common.field-add')} />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            {layout.addable.map((keys, gi) => (
              <Fragment key={gi}>
                {gi > 0 && <MenuSeparator />}
                {keys.filter((key) => key !== 'note').map((key) => (
                  <MenuItem key={key} onClick={() => add(key)}>
                    <FieldIcon field={key} />
                    {fields[key].label}
                  </MenuItem>
                ))}
              </Fragment>
            ))}
            {isOrg && (
              <>
                <MenuSeparator />
                <MenuItem onClick={() => setAddingLoose(id)}>
                  <LinkIcon className="text-muted-foreground" />
                  {tr('thing.org-connection')}
                </MenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </Group>}

      </Column>
      <Column>
      {isOrg && <OrgLinksGroup id={id} adding={addingLoose === id} onAdded={() => setAddingLoose(null)} />}
      {/* to read, their organisations are part of their life story */}
      {!isOrg && editing && <ExperienceGroup id={id} onAdd={() => setOrgOpen(true)} />}
      <ConnectionsGroup id={id} thing={t} />
      {!isOrg && <RelevantPeople key={`relevant-${id}`} id={id} />}
      <EventsGroup id={id} role={isOrg ? 'host' : 'guest'} />
      </Column>
      </Columns>

      <DocumentsGroup id={id} />
      <UsageFooter id={id} stamps={t} />

      {importReq && <ContactImport request={importReq} contactId={id} onClose={() => setImportReq(null)} onDone={setImportNote} />}
      <HistoryDialog thingId={id} open={historyOpen} onOpenChange={setHistoryOpen} />
      {!isOrg && <ConnectionAddDialog ends={[id, ['org']]} open={orgOpen} onOpenChange={setOrgOpen} />}
    </div>
    </EditThing>
    </ReadOnly>
  )
}
