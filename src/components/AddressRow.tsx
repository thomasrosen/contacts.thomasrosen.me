import { tr } from '@/i18n'
import { Menu } from '@base-ui/react/menu'
import { Check, ExternalLink, Loader, MapPin, MessageSquare, Pencil, Plus } from '@/components/icons'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Autocomplete, AutocompleteContent, AutocompleteInput, AutocompleteItem, AutocompleteList } from '@/components/ui/autocomplete'
import { Button } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import {
  ADR_PART_KEYS,
  addressFormat,
  addressLines,
  areaParts,
  approxKey,
  commentKey,
  COUNTRIES,
  editOrder,
  facetLabel,
  facetOfField,
  facetParts,
  hasParts,
  linesToText,
  partsOf,
  type AddressParts,
  type AdrFieldKey,
  type AdrPartKey,
} from '@/model/address'
import { bookHits } from '@/model/addressSearch'
import type { FieldDef } from '@/model/fields'
import { partsAround, placeDetails, searchPlaces, type PlaceHit } from '@/model/geocode'
import { addProp, addressTypeOf, adrPeriod, displayName, getThing, kindOf, propsOf, propValue, removeProp, setProp, setVal, val } from '@/model/ops'
import { readShared } from '@/model/placeFind'
import { mapLinkIn } from '@/model/placeLinks'
import { addShared, mapLabel } from '@/model/placesImport'
import { addressAtSpot, categoriesOf, formatGeo, linkedPlace, linkTo, linkToOrg, orgOf, personLabels, placeInfo, placeTitle, setSpot } from '@/model/places'
import { addressQuery, MAP_SERVICES, orgQuery, placeQuery, type MapQuery } from '@/model/mapLinks'
import { useGeoVersion } from '@/model/geoCache'
import { PLACE_FACETS, targetOf } from '@/model/geoData'
import { placeOf } from '@/model/geoPeople'
import { KIND, type YProp, type YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { useCompact } from '@/hooks/useCompact'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import { FieldPeople } from './FieldPeople'
import { InfoButton, LabelInput } from './Fields'
import { CategoryBadges, EmojiTile } from './PlaceParts'
import { RemoveButton, useReadOnly } from './Grouped'
import { ThingAvatar } from './ThingAvatar'
import { MapLink, MapMenu } from './MapLinks'
import { Markdown } from './Markdown'
import { noCallout } from './PersonActions'
import { DateInput } from './DateInput'
import { useSyncStatus } from './Settings'

/** Is the name just the parts written out (old entries kept the whole address as text)? Then it is not shown twice. */
const sameText = (text: string, lines: ReturnType<typeof addressLines>) => {
  const flat = (s: string) => s.toLowerCase().replace(/[\s,]+/g, ' ').trim()
  const withoutCountry = lines.filter((l) => !l.some((t) => 'field' in t && t.field === 'country'))
  return [linesToText(lines), linesToText(withoutCountry)].some((x) => flat(x) === flat(text))
}

/** Behind the small plus: shown once filled or picked there. */
const MORE_FIELDS: AdrPartKey[] = ['neighbourhood', 'sublocality', 'cityDistrict', 'county', 'region', 'extended']
const FIELD_LABEL: Record<AdrFieldKey, string> = {
  street: tr('common.street'),
  houseNumber: tr('common.house-number'),
  extended: tr('common.address-extra'),
  neighbourhood: tr('common.neighbourhood'),
  sublocality: tr('common.suburb'),
  cityDistrict: tr('common.district'),
  postalCode: tr('address.postcode-short'),
  locality: tr('common.place'),
  county: tr('common.county'),
  region: tr('common.state'),
  country: tr('common.country'),
  start: tr('common.from'),
  end: tr('common.to'),
}

type Country = (typeof COUNTRIES)[number]

function CountryPicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const selected = COUNTRIES.find((c) => c.code === value) ?? null
  return (
    <Combobox<Country>
      items={COUNTRIES}
      value={selected}
      onValueChange={(c) => onChange(c?.code ?? '')}
      itemToStringLabel={(c) => c.name}
      isItemEqualToValue={(a, b) => a.code === b.code}
      autoHighlight
    >
      <ComboboxInput className="h-10 w-full" placeholder={tr('common.country')} showClear={!!selected} />
      <ComboboxContent>
        <ComboboxEmpty>{tr('address.no-country-found')}</ComboboxEmpty>
        <ComboboxList>
          {(c: Country) => (
            <ComboboxItem key={c.code} value={c}>
              {c.name}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** A comment under one field of the address, opened from the small speech bubble in it. */
function FieldComment({ value, open, onChange, onClose }: { value: string; open: boolean; onChange: (v: string) => void; onClose: () => void }) {
  if (!value && !open) return null
  return (
    <input
      className="w-full bg-transparent px-2.5 pt-0.5 text-xs text-muted-foreground italic outline-none placeholder:text-muted-foreground/50"
      value={value}
      placeholder={tr('common.comment-approx-example')}
      autoFocus={open && !value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => {
        // only once it is finished: while typing, the space after a word has to stay
        if (value !== value.trim()) onChange(value.trim())
        onClose()
      }}
    />
  )
}

function CommentToggle({ has, onClick, className }: { has: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className={cn('flex size-5 shrink-0 items-center justify-center rounded hover:text-foreground', has ? 'text-primary' : 'text-muted-foreground/60 opacity-0 group-hover/ff:opacity-100', className)}
      title={tr('common.comment')}
      onClick={onClick}
    >
      <MessageSquare className="size-3" />
    </button>
  )
}

const fieldBox =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 pr-7 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * A field whose label sits inside it: as placeholder while empty, small at the top once filled.
 * With suggestions from the address book and (online) from OpenStreetMap; picking one fills the
 * empty fields around it.
 */
function PlaceField({
  field,
  label,
  hint,
  value,
  onChange,
  onPick,
  things,
  context,
  comment,
  onComment,
  className,
  autoFocus,
}: {
  field: AdrPartKey | 'name'
  label: string
  /** longer text while empty, e.g. with an example */
  hint?: string
  value: string
  onChange: (v: string) => void
  onPick?: (hit: PlaceHit) => void
  /** for the name: what in the book can be meant by it */
  things?: { orgs?: boolean; places?: boolean }
  /** narrows the OSM search, e.g. the town for a street */
  context?: string
  comment?: string
  onComment?: (v: string) => void
  className?: string
  autoFocus?: boolean
}) {
  const { doc, accessKey } = useApp()
  const { online } = useSyncStatus()
  const [query, setQuery] = useState<string | null>(null)
  const [osmHits, setOsmHits] = useState<PlaceHit[]>([])
  const [commentOpen, setCommentOpen] = useState(false)
  const searching = !!onPick && query !== null

  // OSM: only while online, after a pause in typing, from three characters on (see geocode.ts)
  useEffect(() => {
    if (!searching || !online || (query ?? '').trim().length < 3) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      searchPlaces(field, query!, context ?? '', accessKey, ctrl.signal)
        .then(setOsmHits)
        .catch(() => setOsmHits([]))
    }, 450)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [searching, online, query, field, context, accessKey])

  const osm = searching && online && (query ?? '').trim().length >= 3 ? osmHits : []
  const book = searching ? bookHits(doc, field, query!, things) : []
  const seen = new Set(book.map((h) => `${h.value}|${h.detail}`.toLowerCase()))
  const items = [...book, ...osm.filter((h) => !seen.has(`${h.value}|${h.detail}`.toLowerCase()))].slice(0, 8)
  const filled = !!value

  return (
    <div className={cn('min-w-0', className)}>
      <Autocomplete
        value={value}
        onValueChange={(v, d) => {
          if (d.reason === 'item-press') return
          onChange(v)
          setQuery(v)
        }}
        items={items}
        filteredItems={items}
        itemToStringValue={(h: PlaceHit) => h.value}
        onOpenChange={(open) => {
          if (!open) setQuery(null)
        }}
      >
        <div className="group/ff relative">
          <AutocompleteInput data-place-field className={cn(fieldBox, filled && 'pt-3.5')} autoFocus={autoFocus} aria-label={label} />
          <span
            className={cn(
              'pointer-events-none absolute left-2.5 max-w-[calc(100%-2.5rem)] truncate transition-all',
              filled ? 'top-1 text-3xs leading-none text-muted-foreground' : 'top-1/2 -translate-y-1/2 text-sm text-muted-foreground/70',
            )}
          >
            {filled ? label : (hint ?? label)}
          </span>
          {onComment && <CommentToggle has={!!comment} onClick={() => setCommentOpen(true)} className="absolute top-1/2 right-1.5 -translate-y-1/2" />}
        </div>
        {items.length > 0 && (
          <AutocompleteContent className="min-w-[min(20rem,var(--available-width))]">
            <AutocompleteList>
              {(h: PlaceHit) => (
                <AutocompleteItem key={h.key} value={h} onClick={() => onPick?.(h)}>
                  {h.thing && (kindOf(getThing(doc, h.thing)) === KIND.org ? <ThingAvatar thing={getThing(doc, h.thing)} size={28} mark={false} /> : <EmojiTile size={28} />)}
                  <span className="min-w-0">
                    <span className="block truncate">{h.value}</span>
                    {h.detail && <span className="block truncate text-xs text-muted-foreground">{h.detail}</span>}
                  </span>
                </AutocompleteItem>
              )}
            </AutocompleteList>
            {osm.length > 0 && <p className="border-t px-2.5 py-1 text-3xs text-muted-foreground">{tr('address.suggestions-by')}</p>}
          </AutocompleteContent>
        )}
      </Autocomplete>
      {onComment && <FieldComment value={comment ?? ''} open={commentOpen} onChange={onComment} onClose={() => setCommentOpen(false)} />}
    </div>
  )
}

/** Von / Bis with its comment. */
export function DateRow({ label, value, placeholder, onChange, comment, onComment, approx, onApprox }: { label: string; value: string; placeholder: string; onChange: (v: string) => void; comment: string; onComment: (v: string) => void; approx: string; onApprox: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="group/ff">
      <div className="flex items-center gap-2">
        <span className="w-8 shrink-0 text-sm text-muted-foreground">{label}</span>
        <DateInput value={value} yearPlaceholder={placeholder} onChange={onChange} approx={approx} onApprox={onApprox} approxUnsigned={label === tr('common.from') ? 1 : -1} className="flex-1" />
        <CommentToggle has={!!comment} onClick={() => setOpen(true)} />
      </div>
      <div className="pl-8">
        <FieldComment value={comment} open={open} onChange={onComment} onClose={() => setOpen(false)} />
      </div>
    </div>
  )
}

/**
 * An address: label, then either the address to read (each part can be clicked to see who else
 * has it) or, while editing, its name, its parts and when the person lived/worked there.
 */
const PlaceThumb = lazy(() => import('./PlaceThumb'))
const THUMB = 76
const PLACES = { places: true }, ORGS_AND_PLACES = { orgs: true, places: true }

/**
 * The map next to an address: the most exact place that is loaded, as tall as the whole entry
 * (from the label down); a click shows the place and who else is there.
 */
function AddressPreview({ parts, from, query, children }: { parts: AddressParts; from: string; query: MapQuery | null; children?: ReactNode }) {
  const { select } = useApp()
  useGeoVersion()
  const box = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(THUMB)
  useEffect(() => {
    const el = box.current
    if (!el) return
    // in steps, so a little more text does not draw the picture again
    const ro = new ResizeObserver(() => setHeight(Math.max(THUMB, Math.ceil(el.clientHeight / 12) * 12)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const at = placeOf(parts)
  // not loaded yet: the most exact place it could be, where it can be loaded
  const target = at?.target ?? PLACE_FACETS.map((f) => targetOf(f, parts)).find((t) => !!t)
  if (!target) return null
  return (
    <div ref={box} className="relative shrink-0 self-stretch overflow-hidden rounded-xl" style={{ width: THUMB, minHeight: THUMB }}>
      <MapMenu
        query={query}
        render={
          <button
            className={cn('absolute inset-0 transition hover:brightness-95', noCallout)}
            title={at ? tr('address.on-map-who', { name: at.entry.name }) : tr('address.no-map-load')}
            onClick={() => select({ kind: 'adr', facet: target.facet, parts: target.parts, from })}
          />
        }
      >
        {at ? (
          <Suspense fallback={<span className="block size-full rounded-xl bg-[#f3f1ec] dark:bg-[#2b2c30] ring-1 ring-black/10 dark:ring-white/10" />}>
            <PlaceThumb placeKey={at.entry.key} width={THUMB} height={height} />
          </Suspense>
        ) : (
          <span className="flex size-full items-center justify-center rounded-xl bg-muted text-muted-foreground ring-1 ring-black/5 dark:ring-white/10">
            <MapPin className="size-5" />
          </span>
        )}
      </MapMenu>
      {children}
    </div>
  )
}

/** place: the place of an event, or the address of a place – only where it is, without a label and a period of its own */
export function AddressRow({ thingId, thing, def, propId, prop, removable, autoFocus, place: placeOnly = false }: { thingId: string; thing: YThing; def: FieldDef; propId: string; prop: YProp; removable: boolean; autoFocus?: boolean; place?: boolean }) {
  const { doc, user, select, accessKey } = useApp()
  const text = propValue(prop)
  const parts = partsOf(prop)
  const label = (prop.get('label') as string) ?? ''
  const comment = (prop.get('comment') as string) ?? ''
  const start = (prop.get('start') as string) ?? ''
  const end = (prop.get('end') as string) ?? ''
  const [editing, setEditing] = useState(() => !!autoFocus || (!text.trim() && !hasParts(parts) && !prop.get('place')))
  const [nameShown, setNameShown] = useState(!!autoFocus)
  const [commentOpen, setCommentOpen] = useState(false)
  const [tapMenu] = useState(() => Menu.createHandle())
  const [tapped, setTapped] = useState(false)
  const [shown, setShown] = useState<AdrPartKey[]>([])
  const [focusField, setFocusField] = useState<AdrPartKey | null>(null)
  const latestPick = useRef(0)
  const [linkState, setLinkState] = useState<'' | 'loading' | string>('')
  const focus = useFieldFocus(propId)
  const read = useReadOnly()
  // the menu on a phone is for editing; what can be looked up is a link then, as on the desktop
  const compact = useCompact() && !read
  const set = (field: string, v: string) => setProp(doc, user, thing, propId, field, v)
  /** as it was typed: for the fields, or the space after a word would be gone before the next one */
  const raw = (field: string) => (prop.get(field) as string | undefined) ?? ''
  const get = (field: string) => raw(field).trim()
  const isPlace = kindOf(thing) === KIND.place
  const linked = isPlace ? undefined : linkedPlace(doc, prop)
  // what is meant at that address: somebody was at the café, not only in the house
  const org = isPlace || kindOf(thing) === KIND.org ? undefined : orgOf(doc, prop)
  /** another name: no longer that organisation, and no longer the place it was copied from */
  const rename = (v: string) =>
    doc.transact(() => {
      if (get('org')) set('org', '')
      if (get('place') && text.trim() && (org || text.trim() === linked?.name)) set('place', '')
      set('value', v)
    })
  const lines = addressLines(parts)
  const areas = areaParts(parts)
  const period = adrPeriod(doc, prop)

  const commentInput = read ? comment && <p className="text-xs text-muted-foreground italic">{comment}</p> : (comment || commentOpen) && (
    <input
      className="w-full bg-transparent pb-1 text-xs text-muted-foreground italic outline-none placeholder:text-muted-foreground/50"
      value={comment}
      placeholder={tr('common.comment-example')}
      autoFocus={commentOpen && !comment}
      onChange={(e) => set('comment', e.target.value)}
      onBlur={() => setCommentOpen(false)}
    />
  )
  const commentButton = (className = 'mt-1.5') => !read && (
    <button
      className={cn(className, 'hover:text-foreground', comment ? 'text-primary' : 'text-muted-foreground opacity-0 group-hover:opacity-100')}
      title={tr('address.comment-for')}
      onClick={() => setCommentOpen(true)}
    >
      <MessageSquare className="size-3.5" />
    </button>
  )

  if (!editing || read) {
    const partComments = (Object.keys(FIELD_LABEL) as AdrFieldKey[]).map((k) => [k, get(commentKey(k))] as const).filter(([, c]) => c)
    const partButton = (field: AdrPartKey, value: string, key: number | string) => {
      const facet = facetOfField(field)
      if (!facet) return <span key={key}>{value}</span>
      const wanted = facetParts(facet, parts)
      return (
        <button
          key={key}
          className="rounded-sm text-left decoration-muted-foreground/50 underline-offset-2 hover:underline"
          title={tr('address.who-else-has', { x: FIELD_LABEL[field], wanted: facetLabel(facet, wanted) })}
          onClick={() => select({ kind: 'adr', facet, parts: wanted, from: thingId })}
        >
          {value}
        </button>
      )
    }
    const iconClass = 'shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground'
    const named = !!text.trim() && !(hasParts(parts) && sameText(text, lines))
    const orgThing = getThing(doc, org)
    const meant = orgThing ?? (kindOf(thing) === KIND.org ? thing : undefined)
    const query = orgQuery(meant, displayName(meant), linked && !hasParts(parts) ? placeQuery(linked) : isPlace ? placeQuery(placeInfo(doc, thingId, thing)) : addressQuery(named ? text : '', parts))
    // only a spot: its name, else where it is
    const spot = linked && !hasParts(parts) && (linked.rough && !linked.name && !hasParts(linked.parts) ? tr('common.location-approx') : linked.name || hasParts(linked.parts) ? placeTitle(linked) : linked.geo ? formatGeo(linked.geo).replace(',', ', ') : placeTitle(linked))
    const address = (asButtons: boolean) => (
      <>
        {named && !orgThing && <p className={cn('break-words whitespace-pre-wrap', hasParts(parts) && 'font-medium')}>{text}</p>}
        {lines.map((line, i) => (
          <div key={i} className={cn('break-words', (named || orgThing || i > 0) && hasParts(parts) && 'text-muted-foreground')}>
            {line.map((tok, j) => ('sep' in tok ? <span key={j}>{tok.sep}</span> : asButtons ? partButton(tok.field, tok.value, j) : <span key={j}>{tok.value}</span>))}
          </div>
        ))}
        {areas.length > 0 && (
          <div className="break-words text-muted-foreground">
            {areas.map((a, i) => (
              <span key={a.field}>
                {i > 0 && ' · '}
                {asButtons ? partButton(a.field, a.value, a.field) : a.value}
              </span>
            ))}
          </div>
        )}
      </>
    )
    // every part that can be looked up, once each (for the menu)
    const menuParts: { field: AdrPartKey; value: string }[] = []
    for (const tok of [...lines.flat(), ...areas]) {
      if ('sep' in tok || !facetOfField(tok.field) || menuParts.some((m) => facetOfField(m.field) === facetOfField(tok.field))) continue
      menuParts.push({ field: tok.field, value: tok.value })
    }
    const info = <InfoButton prop={prop} thing={thing} fieldKey={def.key} className={hasParts(parts) && !isPlace ? 'absolute top-1 right-1 mt-0 flex size-5 items-center justify-center rounded-full bg-white/85 dark:bg-black/70 text-muted-foreground shadow-sm' : undefined} />
    return (
      // with the map the right edge is as narrow as top and bottom, so it sits in the corner
      <div className={cn('group flex items-start gap-2 py-2 pl-3', (hasParts(parts) && !isPlace) || linked ? 'pr-2' : 'pr-3')} {...focus}>
        {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
        <div className="flex min-w-0 flex-1 items-stretch gap-3">
          {/* like Apple Contacts: the label above the address, all in one size */}
          <div className="relative min-w-0 flex-1 text-sm leading-snug">
            <FieldPeople field={propId} />
            <div className={cn('flex items-center gap-2', placeOnly && 'absolute top-0 right-0 rounded-sm bg-background')}>
              {!placeOnly && <LabelInput def={def} value={label} onChange={(v) => set('label', v)} className="min-w-0 flex-1" inputClassName="py-0 text-sm leading-snug font-medium" />}
              {query && (
                <MapLink query={query} className={cn(iconClass, 'max-lg:hidden data-popup-open:opacity-100')}>
                  <ExternalLink className="size-3.5" />
                </MapLink>
              )}
              {!read && (
                <button className={cn(iconClass, 'max-lg:hidden')} title={tr('common.edit')} onClick={() => setEditing(true)}>
                  <Pencil className="size-3.5" />
                </button>
              )}
              {commentButton(cn('shrink-0', !comment && 'max-lg:hidden'))}
              {(!hasParts(parts) || isPlace) && info}
            </div>
            {orgThing && (
              <button className="my-0.5 flex max-w-full items-center gap-2 text-left transition hover:brightness-95" title={tr('address.open-org', { orgThing: displayName(orgThing) })} onClick={() => select({ kind: 'things', ids: [org!] })}>
                <ThingAvatar thing={orgThing} size={28} />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{displayName(orgThing)}</span>
                  <CategoryBadges categories={categoriesOf(doc, orgThing)} />
                </span>
              </button>
            )}
            {!text.trim() && !hasParts(parts) && !linked && !org ? (
              <button className="text-muted-foreground/60" disabled={read} onClick={() => setEditing(true)}>
                {def.placeholder}
              </button>
            ) : compact ? (
              // on a phone: a tap opens a menu – edit first, then each part to see who else is there
              // (held: the map services, so only a real tap opens this one); the handle ties the trigger to this menu, not to the one around it
              <DropdownMenu handle={tapMenu} open={tapped} onOpenChange={(open, d) => d.reason !== 'trigger-press' && setTapped(open)}>
                <MapMenu query={query} render={<DropdownMenuTrigger handle={tapMenu} nativeButton={false} render={<div role="button" tabIndex={0} className={cn('block w-full cursor-pointer text-left', noCallout)} />} onClick={() => setTapped(true)} />}>
                  {address(false)}
                </MapMenu>
                <DropdownMenuContent align="start" className="w-64">
                  <MenuItem onClick={() => setEditing(true)}>
                    <Pencil /> {tr('common.edit')}
                  </MenuItem>
                  {query &&
                    MAP_SERVICES.map((s) => (
                      <MenuItem key={s.name} render={<a href={s.href(query)} target="_blank" rel="noreferrer" />}>
                        <ExternalLink /> {s.name}
                      </MenuItem>
                    ))}
                  <MenuItem onClick={() => setCommentOpen(true)}>
                    <MessageSquare /> {tr('common.comment')}
                  </MenuItem>
                  {menuParts.length > 0 && <MenuSeparator />}
                  {menuParts.map(({ field, value }) => {
                    const facet = facetOfField(field)!
                    const wanted = facetParts(facet, parts)
                    return (
                      <MenuItem key={field} onClick={() => select({ kind: 'adr', facet, parts: wanted, from: thingId })}>
                        <span className="min-w-0">
                          <span className="block truncate">{value}</span>
                          <span className="block text-xs text-muted-foreground">{tr('address.who-else', { x: FIELD_LABEL[field] })}</span>
                        </span>
                      </MenuItem>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <MapMenu query={query} render={<div />}>
                {address(true)}
              </MapMenu>
            )}
            {period && <p className="mt-0.5 text-xs text-muted-foreground">{period}</p>}
            {spot && spot !== text.trim() && !orgThing && (
              <button className="block text-left text-muted-foreground hover:underline" onClick={() => select({ kind: 'place', id: linked!.id })}>
                {spot}
              </button>
            )}
            {partComments.map(([k, c]) => (
              <p key={k} className="text-xs text-muted-foreground italic">
                {FIELD_LABEL[k]}: <Markdown text={c} />
              </p>
            ))}
            {commentInput}
          </div>
          {hasParts(parts) && !isPlace && (
            <AddressPreview parts={parts} from={thingId} query={query}>
              {info}
            </AddressPreview>
          )}
          {!hasParts(parts) && linked && (
            <button className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-muted-foreground transition hover:brightness-95" style={{ width: THUMB, height: THUMB }} title={tr('address.open-place')} onClick={() => select({ kind: 'place', id: linked.id })}>
              {linked.geo && (
                <Suspense fallback={null}>
                  <span className="absolute inset-0">
                    <PlaceThumb spot={linked.geo} width={THUMB} height={THUMB} />
                  </span>
                </Suspense>
              )}
              <MapPin filled={!!linked.geo} className={cn('relative size-5', linked.geo && '-translate-y-1/2 text-[#ff9f0a] drop-shadow-sm')} />
            </button>
          )}
        </div>
      </div>
    )
  }

  // ------------------------------------------------------------ editing
  const fmt = addressFormat(parts.country)
  const { numberFirst, zipFirst } = editOrder(parts.country)
  const labelOf = (k: AdrPartKey) => (k === 'region' || k === 'postalCode' || k === 'locality' ? fmt.labels[k] : FIELD_LABEL[k])
  // countries whose postal address needs the region (US state …) show it next to the country
  const regionInMain = !['DE', 'AT', 'CH'].includes(fmt.country) && fmt.lines.some((l) => l.some((t) => 'field' in t && t.field === 'region'))
  const more = MORE_FIELDS.filter((k) => !(k === 'region' && regionInMain))
  const visibleMore = more.filter((k) => get(k) || shown.includes(k))
  const hidden = more.filter((k) => !visibleMore.includes(k))

  // most houses have no name: only on request
  const nameHidden = isPlace && hasParts(parts) && !text.trim() && !nameShown

  /** Says what an organisation or a place says; `parts`: also instead of the address that was there. */
  const linkWith = (link: Record<string, string>, parts: boolean) =>
    doc.transact(() => {
      if (parts) for (const k of ADR_PART_KEYS) if (get(k) && !link[k]) set(k, '')
      for (const k of ['place', 'org']) if (get(k) && !link[k]) set(k, '')
      for (const [k, v] of Object.entries(link)) set(k, v)
      // nobody lives in a café: they were there
      const visit = link.org && addressTypeOf(doc, label) === 'home' && personLabels(doc).find((l) => l.type === 'visit')
      if (visit) set('label', visit.label)
    })

  /** Fill in the empty fields around a picked suggestion; nothing already filled in is overwritten. */
  const pick = (field: AdrPartKey | 'name', hit: PlaceHit) => {
    const n = ++latestPick.current
    const at = getThing(doc, hit.thing)
    if (at) {
      // from the book: linked to it, with the address it has now
      return linkWith(kindOf(at) === KIND.org ? linkToOrg(doc, hit.thing!) : linkTo(placeInfo(doc, hit.thing!, at)), hasParts(hit.parts))
    }
    if (field === 'name') for (const k of ['place', 'org']) if (get(k)) set(k, '')
    if (field === 'name') {
      if (hit.name) set('value', hit.name)
    } else set(field, hit.value)
    const apply = (p: AddressParts) =>
      doc.transact(() => {
        for (const [k, v] of Object.entries(partsAround(field, p)) as [AdrPartKey, string][]) if (k !== field && v && !get(k)) set(k, v)
      })
    apply(hit.parts)
    if (hit.source === 'osm')
      void placeDetails(hit, accessKey).then((p) => {
        if (n === latestPick.current) apply(p)
      })
  }

  /** a link from Google Maps or Apple Karten in any field: the whole address from it, and the organisation when it has a name */
  const pasteLink = async (pasted: string) => {
    const n = ++latestPick.current
    setLinkState('loading')
    const p = await readShared(pasted, accessKey, true).catch(() => undefined)
    if (n !== latestPick.current) return
    if (p === undefined) return setLinkState(navigator.onLine ? tr('common.link-unreadable') : tr('common.online-only'))
    if (p?.list) return setLinkState(tr('common.link-is-list'))
    if (!p || !(p.name || p.parts || p.geo)) return setLinkState(tr('common.link-no-place'))
    setLinkState('')
    doc.transact(() => {
      if (isPlace) {
        linkWith({ ...(p.parts as Record<string, string>), value: text.trim() || (p.name ?? '') }, !!p.parts)
        if (p.geo) setSpot(doc, user, thing, formatGeo(p.geo))
      } else if (kindOf(thing) === KIND.org) {
        // the link is this organisation, or at least where it is
        if (p.parts || !hasParts(parts)) linkWith({ ...addressAtSpot(doc, user, { parts: p.parts, geo: p.geo ?? p.near, rough: !p.geo }), value: text }, true)
        if (p.name && !val(thing, 'name').trim()) setVal(doc, user, thing, 'name', p.name)
        if (p.name && p.url && !propsOf(thing, 'url').some(([, u]) => propValue(u) === p.url)) addProp(doc, user, thing, 'url', { value: p.url, label: mapLabel(p.url) })
      } else if (p.name) linkWith(linkToOrg(doc, addShared(doc, user, p)), true)
      else linkWith({ ...(p.parts ? (p.parts as Record<string, string>) : addressAtSpot(doc, user, p)), value: '' }, true)
    })
  }

  const place = (field: AdrPartKey, className?: string, context?: string): ReactNode => (
    <PlaceField
      key={field}
      field={field}
      label={labelOf(field)}
      value={raw(field)}
      onChange={(v) => set(field, v)}
      onPick={field === 'houseNumber' || field === 'extended' ? undefined : (h) => pick(field, h)}
      context={context}
      comment={raw(commentKey(field))}
      onComment={(v) => set(commentKey(field), v)}
      className={className}
      autoFocus={focusField === field}
    />
  )
  const town = [get('postalCode'), get('locality')].filter(Boolean).join(' ')
  const street = [place('street', 'flex-1', town), place('houseNumber', 'w-20 shrink-0')]
  const postal = [place('postalCode', 'w-28 shrink-0'), place('locality', 'flex-1', get('region'))]

  return (
    <div
      className="group relative grid gap-1.5 px-3 py-2"
      {...focus}
      onPasteCapture={(e) => {
        const text = e.clipboardData.getData('text')
        if (!(e.target as HTMLElement).closest('[data-place-field]') || !mapLinkIn(text)) return
        e.preventDefault()
        e.stopPropagation()
        void pasteLink(text)
      }}
    >
      <FieldPeople field={propId} className="pointer-events-none absolute top-0 right-3 flex gap-0.5" />
      <div className="flex items-start gap-2">
        {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
        {/* wide enough for "Geschäftsstelle" */}
        {!placeOnly && <LabelInput def={def} value={label} onChange={(v) => set('label', v)} className="mt-0.5 w-40 shrink-0" />}
        <span className="flex-1" />
        {commentButton()}
        <InfoButton prop={prop} thing={thing} fieldKey={def.key} />
      </div>
      {commentInput}
      {!nameHidden && (
        <PlaceField
          field="name"
          label={tr('common.name')}
          hint={isPlace ? tr('address.name-example') : tr('address.name-or-link')}
          value={text}
          onChange={rename}
          onPick={(h) => pick('name', h)}
          things={isPlace ? undefined : kindOf(thing) === KIND.org ? PLACES : ORGS_AND_PLACES}
          autoFocus={(autoFocus && !hasParts(parts)) || (isPlace && nameShown)}
        />
      )}
      {linkState && (
        <p className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground" role="status">
          {linkState === 'loading' ? (
            <>
              <Loader className="size-3 animate-spin" /> {tr('address.link-reading')}
            </>
          ) : (
            linkState
          )}
        </p>
      )}
      <div className="flex gap-1.5">{numberFirst ? [...street].reverse() : street}</div>
      <div className="flex gap-1.5">{zipFirst ? postal : [...postal].reverse()}</div>
      <div className="flex gap-1.5">
        {regionInMain && place('region', 'flex-1')}
        <div className="min-w-0 flex-1">
          <CountryPicker value={parts.country ?? ''} onChange={(code) => set('country', code)} />
        </div>
      </div>
      {visibleMore.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5">
          {visibleMore.map((k) => place(k, k === 'extended' ? 'col-span-2' : undefined, k === 'county' || k === 'region' || k === 'extended' ? '' : get('locality')))}
        </div>
      )}
      {!placeOnly && (
        <div className="mt-1 grid gap-1">
          <DateRow label={tr('common.from')} value={start} placeholder={tr('common.year-placeholder')} onChange={(v) => set('start', v)} comment={raw(commentKey('start'))} onComment={(v) => set(commentKey('start'), v)} approx={get(approxKey('start'))} onApprox={(v) => set(approxKey('start'), v)} />
          <DateRow label={tr('common.to')} value={end} placeholder={start ? tr('common.today-lower') : tr('common.year-placeholder')} onChange={(v) => set('end', v)} comment={raw(commentKey('end'))} onComment={(v) => set(commentKey('end'), v)} approx={get(approxKey('end'))} onApprox={(v) => set(approxKey('end'), v)} />
          {period && <p className="pl-10 text-xs text-muted-foreground">{period}</p>}
        </div>
      )}
      <div className="flex items-center gap-2">
        {(hidden.length > 0 || nameHidden) && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" />}>
              <Plus /> {tr('common.field-add')}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {nameHidden && <MenuItem onClick={() => setNameShown(true)}>{tr('common.name')}</MenuItem>}
              {hidden.map((k) => (
                <MenuItem
                  key={k}
                  onClick={() => {
                    setShown((s) => [...s, k])
                    setFocusField(k)
                  }}
                >
                  {labelOf(k)}
                </MenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setEditing(false)}>
          <Check /> {tr('common.done')}
        </Button>
      </div>
    </div>
  )
}
