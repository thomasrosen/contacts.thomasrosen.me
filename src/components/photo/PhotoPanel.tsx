import { wordText } from '@/model/words'
import { locale, tr } from '@/i18n'
import { Notice } from '@/components/Notice'
import { ListRow, RowText } from '@/components/ListRow'
import { Check, CloudCheck, CloudUpload, Ellipsis, ScanFace, Scan, X, CircleOff, Sparkles } from '@/components/icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { WhereIs } from '../Servers'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { selectionOf, useUi } from '@/state/ui'
import { cn } from '@/lib/utils'
import { dateInWords, sortDates, type OwnDate } from '@/model/dates'
import { joinWhen, splitWhen } from '@/model/events'
import { mediaPage } from '@/model/facts'
import type { FieldDef } from '@/model/fields'
import { setIdentity } from '@/model/identities'
import { docTitle, guideOf, similarTo } from '@/model/documents'
import { textNow, useMediaTexts } from '@/model/mediaText'
import { takenThen, whenOn } from '@/model/textFind'
import { useDocVersion } from '@/hooks/useY'
import { useMakerOf } from '@/model/makersHere'
import { answerMaker, areasOfFile, docKind, hasPicture, isCode, isDocument, isPdf, isPicture, isVideo, TAKEN, wholeSum, type ExifTag, type Media, type MediaDate } from '@/model/media'
import { makersOf, shownOn } from '@/model/mediaFilter'
import { linkMedia, mayPatch, mediaOf, patchMedia, unlinkMedia, useMediaVersion, want } from '@/model/mediaStore'
import { areaName } from '@/model/areaNames'
import { areasIn } from '@/model/areas/list'
import { loadExif } from '@/model/mediaPictures'
import { getThing, kindOf, nickOf, resolveWho, uid } from '@/model/ops'
import { parseApprox } from '@/model/period'
import { placeHint } from '@/model/photoLook'
import { around } from '@/model/whoOnIt'
import { livePlaces, parseGeo, placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { laid } from '@/model/sheetLaid'
import { isUnnamed } from '@/model/unnamed'
import { DateInput, TimeInput } from '../DateInput'
import { LabelInput } from '../Fields'
import { openDocument } from '../doc/Documents'
import { DocThumb } from '../doc/DocThumb'
import { FoundText, inLine, NamedInText, useFound } from '../doc/Found'
import { AddRow, appleGreen, fieldBox, Group, RemoveButton } from '../Grouped'
import { FactsSection } from '../facts/FactsGroup'
import { MediaAreas } from '../AreaPicker'
import { NicknameField, subWithout } from '../NicknameField'
import { PersonPicker } from '../PersonPicker'
import { UsageFooter } from '../Usage'
import { PlaceSpot } from '../PlacePage'
import { GeoRow } from '../PlaceParts'
import { bytes, clock, dayWords, length, number, time } from './format'
import { editSpot, isPersonLink, nameLink, setMarks, useMarks } from './marks'
import { fileType, MediaCrop } from './MediaView'
import { showPhoto } from './open'
import { ProfilePhotoItem } from './ProfilePhotoItem'
import { SwitchRow } from '../calendar/setting-row'
import { Notes } from '../Notes'
import { GuideSource } from '../doc/GuideView'
import { Inside, Linked, ShownIn } from '../doc/Inside'
import { Versions } from '../doc/Versions'
import { Transcripts } from '../doc/AudioView'
import { usePlayed } from '../doc/heard'
import { VoiceList } from '../doc/Voices'
import { MakerAnswer, whyMaker } from './MakerQuestions'
import { LabelsGroup } from './LabelsGroup'
import { OriginalsGroup } from './Originals'
import { SimilarGroup, StackGroup } from './StackGroup'
import { SheetRows, useShowSheet } from './SheetGroup'
import { createNamed, TAG_KINDS, ThingIcon, thingSub, thingTitle } from './things'

/** What is known about a photo or file, next to it: everything can be changed right here. Sharing and deleting are with the open photo or document itself. */
export function PhotoPanel({ id }: { id: string }) {
  useMediaVersion()
  // the names of the labels
  useDocVersion(useApp().doc)
  const m = mediaOf(id)
  if (!m) return <p className="p-4 text-sm text-muted-foreground">{tr('common.not-found')}</p>
  return (
    <div className="pb-8">
      {m.deletedAt && <Notice tone="danger" className="mx-3 mb-4">{tr('photoPanel.in-trash')}</Notice>}
      <StackGroup key={`stack-${id}`} m={m} />
      <Inside m={m} />
      <Words m={m} />
      {isVideo(m) && !m.deletedAt && <Heard key={`heard-${id}`} m={m} />}
      <Group>
        <Dates m={m} />
        <Camera m={m} />
      </Group>
      <OriginalsGroup m={m} />
      <LabelsGroup m={m} />
      <OnIt m={m} />
      <Written m={m} />
      <NamedInText key={`named-${id}`} m={m} />
      <MadeBy m={m} />
      <Linked m={m} />
      <FromWhere m={m} />
      <ShownIn m={m} />
      <Notes on={id} onGo={(at) => useUi.getState().set({ docSpot: { media: id, ...at } })} />
      {!m.props.fact && <FactsSection on={[mediaPage(id)]} />}
      <Alike m={m} />
      <Where key={`where-${id}`} m={m} />
      <Versions key={`versions-${id}`} m={m} />
      <Everything m={m} />
      <UsageFooter id={id} added={tr('common.added')} stamps={{ get: (key) => m[key as 'createdAt'] }} />
      <div className="mt-4">
        <SimilarGroup key={`similar-${id}`} m={m} />
      </div>
    </div>
  )
}
/** Who speaks in a video, and what they say. */
function Heard({ m }: { m: Media }) {
  const { id, at } = usePlayed(), now = id === m.id ? at : 0
  const go = (start: number) => useUi.getState().set({ docSpot: { media: m.id, start, play: true } }), player = useRef({ play: go })
  return (
    <>
      <VoiceList m={m} now={now} onGo={go} />
      <div className="mx-3 mb-4 grid gap-4">
        <Transcripts m={m} now={now} player={player} />
      </div>
    </>
  )
}

/** Documents that are like it. */
function Alike({ m }: { m: Media }) {
  const texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const alike = useMemo(() => (isDocument(m) ? similarTo(m.id) : []), [m, texts])
  if (!alike.length) return null
  return (
    <Group title={tr('photoPanel.similar')}>
      {alike.map((x) => (
        <ListRow key={x.id} onClick={() => openDocument(x)}>
          <DocThumb m={x} className="size-8 shrink-0 rounded-md" />
          <span className="min-w-0 truncate text-sm font-medium">{docTitle(x)}</span>
        </ListRow>
      ))}
    </Group>
  )
}

/** Keeps what is typed here until the server's answer came round, so the cursor never jumps. */
export function useTyped(value: string, save: (v: string) => void) {
  const [text, setText] = useState(value)
  const [known, setKnown] = useState(value)
  if (known !== value) {
    setKnown(value)
    if (value !== text) setText(value)
  }
  return [text, (v: string) => (setText(v), save(v))] as const
}

/** The server counts a text only now and then while somebody writes. */
const sizeNow = (m: Media) => (m.props.written && textNow(m.id) ? new TextEncoder().encode(textNow(m.id)!.parts.map((p) => p.text).join('')).byteLength : m.size)

function Words({ m }: { m: Media }) {
  const { user } = useApp()
  const [title, setTitle] = useTyped(m.props.title ?? '', (title) => patchMedia(m.id, { by: user, props: { title } }))
  useMediaTexts()
  const text = docKind(m) === 'text' && !isCode(m) && !m.props.noteOf && !m.props.comment && !m.props.fact
  const { doc } = useApp(), mine = areasIn(doc), inIt = mine.filter((a) => areasOfFile(m).includes(a.id))
  const row = 'flex cursor-text items-start gap-3 px-3 py-2.5 text-sm'
  return (
    <Group>
      <label className={row}>
        <span className="w-16 shrink-0 text-muted-foreground">{tr('common.title')}</span>
        <input className="min-w-0 flex-1 bg-transparent font-medium outline-none" value={title} readOnly={!mayPatch(m)} onChange={(e) => setTitle(e.target.value)} />
      </label>
      {mine.length > 1 && !m.deletedAt && (
        <div className={cn(row, 'cursor-default items-center')}>
          <span className="w-16 shrink-0 text-muted-foreground">{tr('areas.title')}</span>
          <span className="min-w-0 flex-1 truncate font-medium">{inIt.map((a) => areaName(doc, a, user)).join(' · ')}</span>
          <MediaAreas media={m} />
        </div>
      )}
      {text && !guideOf(m) && <SwitchRow label={tr('common.note')} checked={!!m.props.sticky} onChange={(sticky) => patchMedia(m.id, { by: user, props: { sticky: sticky || null } })} />}
    </Group>
  )
}

/** A recipe says itself where it is from. */
function FromWhere({ m }: { m: Media }) {
  useMediaTexts()
  const guide = guideOf(m)
  return guide ? <GuideSource guide={guide} /> : null
}

/** Persons, organisations, places and things in the picture. The pointer on a name lights up its spot. */
function OnIt({ m }: { m: Media }) {
  const { doc, user, clickThing, select } = useApp()
  const hot = useMarks((s) => s.hot), edit = useMarks((s) => s.edit)
  const picture = hasPicture(m)
  const rank = (id: string) => TAG_KINDS.findIndex((k) => k.kind === kindOf(getThing(doc, id)))
  const unnamed = m.links.filter(isUnnamed)
  const links = m.links.filter((l) => !isUnnamed(l)).map((l) => ({ l, id: resolveWho(doc, l.thing) })).sort((a, b) => rank(a.id) - rank(b.id))
  const add = (thing: string) => linkMedia(m.id, user, { id: uid(), thing })
  const [failed, setFailed] = useState('')
  return (
    <Group help={picture ? 'faces' : 'documents'} title={picture ? isVideo(m) ? tr('photoPanel.in-video') : tr('photoPanel.on-photo') : tr('common.belongs-to')}>
      {links.map(({ l, id }) => {
        const person = isPersonLink(doc, l), nick = nickOf(doc, l.thing, l.as), sub = subWithout(thingSub(doc, id), nick)
        const kind = kindOf(getThing(doc, id))
        return (
          <div
            key={l.id}
            className={cn('flex items-center gap-3 px-3 py-2 transition-colors', hot === l.id && 'bg-blue-500/10')}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setMarks({ hot: l.id })}
            onPointerLeave={() => setMarks({ hot: '' })}
          >
            <div className="min-w-0 flex-1">
              <button className="flex w-full min-w-0 items-center gap-3 text-left" onClick={() => (kind === KIND.person || kind === KIND.org ? clickThing(id, false) : select(selectionOf(kind, id)))}>
                <ThingIcon id={id} size={32} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{thingTitle(doc, id)}</span>
                  {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                </span>
              </button>
              {kind === KIND.person && <NicknameField className="pl-11" who={id} nick={nick} onChange={(as) => setIdentity(doc, m, user, id, as)} />}
            </div>
            {picture && (
                <button className={cn(round, edit === l.id ? 'bg-blue-600 text-white' : l.shape ? 'text-foreground hover:bg-muted' : 'text-muted-foreground/50 hover:bg-muted hover:text-foreground')} title={l.shape ? tr('common.location-change') : tr('photoPanel.mark-position')} aria-label={l.shape ? tr('common.location-change') : tr('photoPanel.mark-position')} onClick={() => (edit === l.id ? setMarks({ edit: '' }) : editSpot(m, user, l, person))}>
                  {person ? <ScanFace className="size-4.5" /> : <Scan className="size-4.5" />}
                </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger className={cn(round, '-mr-1.5 text-muted-foreground hover:bg-muted')} aria-label={tr('common.more')}>
                <Ellipsis className="size-4.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <ProfilePhotoItem m={m} id={id} onFail={setFailed} />
                {l.shape && (
                  <MenuItem onClick={() => linkMedia(m.id, user, { id: l.id, thing: l.thing, ...(l.as ? { as: l.as } : {}) })}>
                    <CircleOff /> {tr('photoPanel.position-remove')}
                  </MenuItem>
                )}
                <MenuItem variant="destructive" onClick={() => unlinkMedia(m.id, user, l.id)}>
                  <X /> {tr('common.remove')}
                </MenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )
      })}
      {unnamed.map((l) => (
        <div key={l.id} className={cn('flex items-center gap-3 px-3 py-2 transition-colors', hot === l.id && 'bg-blue-500/10')} onPointerEnter={(e) => e.pointerType === 'mouse' && setMarks({ hot: l.id })} onPointerLeave={() => setMarks({ hot: '' })}>
          <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => nameLink(l)}>
            <MediaCrop m={m} shape={l.shape} alone size={32} className={cn('size-8 shrink-0', l.shape?.t === 'circle' ? 'rounded-full' : 'rounded-[22%]')} />
            <span className="text-sm font-medium text-muted-foreground">{tr('common.unnamed')}</span>
          </button>
          <button className={cn(round, 'text-muted-foreground hover:bg-muted')} title={tr('common.remove')} aria-label={tr('common.remove')} onClick={() => unlinkMedia(m.id, user, l.id)}>
            <X className="size-4" />
          </button>
        </div>
      ))}
      {failed && <p className="px-3 py-2 text-sm text-destructive">{failed}</p>}
      {TAG_KINDS.map(({ kind, add: label }) => (
        <PersonPicker key={kind} label={label} kinds={[kind]} exclude={links.map((x) => x.id)} onPick={add} onCreate={(name) => add(createNamed(doc, user, kind, name, areasOfFile(m)))} />
      ))}
    </Group>
  )
}
const round = 'flex size-8 shrink-0 items-center justify-center rounded-full transition-colors'

/** Who took the photo, filmed the video, wrote the document: one or several. Whoever probably did is asked about first. */
function MadeBy({ m }: { m: Media }) {
  const { doc, user, clickThing } = useApp()
  const makers = makersOf(doc, m), asked = useMakerOf(doc, m.id)
  const save = (madeBy: string[]) => patchMedia(m.id, { by: user, props: { madeBy } })
  const add = (id: string) => save([...makers, id])
  return (
    <Group help="makers" title={tr('photoPanel.made-by')}>
      {makers.map((id) => (
        <div key={id} className="flex items-center gap-3 px-3 py-2">
          <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => clickThing(id, false)}>
            <ThingIcon id={id} size={32} />
            <RowText title={thingTitle(doc, id)} sub={thingSub(doc, id)} />
          </button>
          <button className={cn(round, '-mr-1.5 text-muted-foreground hover:bg-muted')} title={tr('common.remove')} aria-label={tr('photoPanel.maker-remove', { id: thingTitle(doc, id) })} onClick={() => save(makers.filter((x) => x !== id))}>
            <X className="size-4" />
          </button>
        </div>
      ))}
      {asked?.by.map((id) => (
        <div key={id} className="flex items-center gap-3 px-3 py-2">
          <ThingIcon id={id} size={32} />
          <RowText title={tr('makers.ask', { name: thingTitle(doc, id) })} sub={whyMaker(asked)} />
          <MakerAnswer onAnswer={(yes) => patchMedia(m.id, answerMaker(m, user, yes, asked.by))} />
        </div>
      ))}
      {m.props.madeWith && (
        <div className="flex items-center gap-3 px-3 py-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
            <Sparkles className="size-4" />
          </span>
          <RowText title={m.props.madeWith} sub={tr('photoPanel.made-with')} />
          <button className={cn(round, '-mr-1.5 text-muted-foreground hover:bg-muted')} title={tr('common.remove')} aria-label={tr('photoPanel.maker-remove', { id: m.props.madeWith })} onClick={() => patchMedia(m.id, { by: user, props: { madeWith: null } })}>
            <X className="size-4" />
          </button>
        </div>
      )}
      <PersonPicker
        label={tr('photoPanel.maker-add')}
        kinds={[KIND.person, KIND.org]}
        exclude={makers}
        first={() => [resolveWho(doc, user), ...shownOn(doc, m)]}
        onPick={add}
        onCreate={(name) => add(createNamed(doc, user, KIND.person, name, areasOfFile(m)))}
        onCreateOrg={(name) => add(createNamed(doc, user, KIND.org, name, areasOfFile(m)))}
      />
    </Group>
  )
}

const DATE: FieldDef = { key: 'mediaDate', label: tr('common.date'), input: 'date', labels: [TAKEN, tr('photoPanel.digitised'), tr('photoPanel.printed')], ownLabelsOnly: true }
/** "Sonntag · 6. Dezember 2026 · 15:42" */
export function whenWords(d: MediaDate, all: OwnDate[]) {
  if (d.approx) return approxWords(d, all)
  return [dayWords(d.value), clock(d.value)].filter(Boolean).join(' · ') || tr('common.no-date-yet-lower')
}
function approxWords(d: MediaDate, all: OwnDate[]) {
  const { date } = splitWhen(d.value)
  const words = dateInWords({ id: d.id, label: d.label ?? '', value: date, approx: parseApprox(d.approx ?? '', 1) }, all)
  return [words.date, clock(d.value), words.note].filter(Boolean).join(' · ') || tr('common.no-date-yet-lower')
}

/** When, and the name of the file. „Anpassen“ opens all dates for changing. */
function Dates({ m }: { m: Media }) {
  const { doc, user } = useApp()
  const [adjust, setAdjust] = useState(false)
  const [editing, setEditing] = useState('')
  const dates = m.props.dates ?? []
  const save = (next: MediaDate[]) => patchMedia(m.id, { by: user, props: { dates: next } })
  const set = (id: string, p: Partial<MediaDate>) => save(dates.map((d) => (d.id === id ? { ...d, ...p } : d)))
  const own: OwnDate[] = dates.map((d) => ({ id: d.id, label: d.label ?? '', value: splitWhen(d.value).date, approx: parseApprox(d.approx ?? '', 1) }))
  const order = editing ? own : sortDates(own)
  const word = 'shrink-0 text-sm font-medium text-blue-600 dark:text-[#4c9dff]'
  if (!adjust) {
    // the one everybody means needs no name
    const [first, ...others] = sortDates(own).map(({ id }) => dates.find((d) => d.id === id)!).sort((a, b) => Number(b.label === TAKEN) - Number(a.label === TAKEN))
    return (
      <div className="px-3 py-2.5 text-sm leading-snug">
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 font-medium">{first ? whenWords(first, own) : tr('photoPanel.no-date')}</p>
          <button className={word} onClick={() => setAdjust(true)}>
            {tr('photoPanel.adjust')}
          </button>
        </div>
        {others.map((d) => (
          <p key={d.id} className="text-muted-foreground">
            {wordText(doc, d.label ?? '') || DATE.label} · {whenWords(d, own)}
          </p>
        ))}
        <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
          {m.ready ? <CloudCheck className="size-4 shrink-0" aria-label={tr('photoPanel.saved')} /> : <CloudUpload className="size-4 shrink-0" aria-label={tr('common.uploading')} />}
          <span className="truncate">{m.name}</span>
        </p>
        <WhereIs m={m} />
        <WhenOnIt m={m} />
      </div>
    )
  }
  return (
    <>
      <div className="flex items-center justify-between px-3 py-2.5 text-sm font-medium">
        {tr('common.date')}
        <button className={word} onClick={() => (setEditing(''), setAdjust(false))}>
          {tr('common.done')}
        </button>
      </div>
      {order.map(({ id }) => {
        const d = dates.find((x) => x.id === id)!, { date, time } = splitWhen(d.value)
        return (
          <div key={id} className="flex items-start gap-2 px-3 py-2">
            <RemoveButton title={tr('common.date-remove')} onClick={() => save(dates.filter((x) => x.id !== id))} />
            <div className={cn('min-w-0 flex-1 text-sm leading-snug', editing !== id && 'pt-1')}>
              {editing === id ? (
                <div className="grid gap-1.5">
                  <LabelInput def={DATE} value={d.label ?? ''} onChange={(label) => set(id, { label })} placeholder={tr('common.what-was-there')} className={cn(fieldBox, 'h-8 w-full px-2 focus-within:ring-2 focus-within:ring-ring/40 [&>button]:right-1.5 [&>button]:opacity-100')} inputClassName="font-medium text-foreground placeholder:text-muted-foreground/60" />
                  <DateInput value={date} onChange={(v) => set(id, { value: joinWhen(v, time) })} approx={d.approx ?? ''} onApprox={(approx) => set(id, { approx })} autoFocus={!d.value} />
                  <div className="flex items-center justify-between gap-2">
                    <TimeInput value={time} onChange={(t) => set(id, { value: joinWhen(date, t) })} />
                    <Button size="sm" variant="secondary" onClick={() => setEditing('')}>
                      <Check /> {tr('common.done')}
                    </Button>
                  </div>
                </div>
              ) : (
                <button className="block w-full rounded-sm text-left" title={tr('common.edit')} onClick={() => setEditing(id)}>
                  <span className="block font-medium">{wordText(doc, d.label ?? '') || DATE.label}</span>
                  <span className="block text-muted-foreground">{whenWords(d, own)}</span>
                </button>
              )}
            </div>
          </div>
        )
      })}
      <AddRow
        label={tr('common.date-add')}
        onClick={() => {
          const id = uid()
          save([...dates, { id, label: dates.some((d) => d.label === TAKEN) ? '' : TAKEN, value: '' }])
          setEditing(id)
        }}
      />
    </>
  )
}

/** The picture says another time than the one noted: one click takes it over. */
function WhenOnIt({ m }: { m: Media }) {
  const { user } = useApp(), found = useFound(m), value = (isPicture(m) || isPdf(m)) && !m.deletedAt ? whenOn(m, found) : undefined
  if (!value) return null
  return (
    <div className="mt-2 flex items-center gap-3">
      <RowText title={[dayWords(value), clock(value)].filter(Boolean).join(' · ')} sub={tr('found.time-on-it')} />
      <button className={cn(round, 'bg-muted text-muted-foreground hover:bg-foreground/10')} title={tr('found.time-not')} aria-label={tr('found.time-not')} onClick={() => patchMedia(m.id, { by: user, props: { means: { ...m.props.means, [value]: [] } } })}>
        <X className="size-4" />
      </button>
      <button className={cn(round, appleGreen)} title={tr('found.time-use')} aria-label={tr('found.time-use')} onClick={() => patchMedia(m.id, { by: user, props: { dates: takenThen(m, value, uid) } })}>
        <Check className="size-4" />
      </button>
    </div>
  )
}

/** What is written on it. */
function Written({ m }: { m: Media }) {
  const found = useFound(m), [whole, setWhole] = useState(false)
  const parts = hasPicture(m) ? (textNow(m.id)?.parts ?? []) : [], text = parts.map((p) => p.text).join('\n')
  if (!text) return null
  return (
    <Group title={tr('photoPanel.text')}>
      <div className="px-3 py-2.5 text-sm">
        {isVideo(m) ? (
          // a tap goes to where it can be seen
          <ul className="grid gap-1">
            {(whole ? parts : parts.slice(0, 3)).map((p, i) => (
              <li key={i} className="flex gap-2 leading-snug">
                <button className="w-10 shrink-0 text-left text-muted-foreground tabular-nums hover:text-foreground" title={tr('photoPanel.show-there')} onClick={() => useUi.getState().set({ docSpot: { media: m.id, start: p.start ?? 0 } })}>
                  {time(p.start ?? 0)}
                </button>
                <span className="min-w-0 break-words select-text" dir="auto">
                  <FoundText m={m} text={p.text} found={inLine(found, parts.slice(0, i).reduce((n, x) => n + x.text.length + 1, 0), p.text)} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p dir="auto" className={cn('leading-snug break-words whitespace-pre-line select-text', !whole && 'line-clamp-3')}>
            <FoundText m={m} text={text} found={found} />
          </p>
        )}
        {text.split('\n').length > 3 && (
          <button className="mt-1 font-medium text-blue-600" onClick={() => setWhole(!whole)}>
            {whole ? tr('photoPanel.less') : tr('common.more')}
          </button>
        )}
      </div>
    </Group>
  )
}

/** Another photo that was probably taken at the same place: one click takes its place over. */
function SamePlace({ m }: { m: Media }) {
  const { doc, user } = useApp()
  const media = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hint = useMemo(() => placeHint(doc, m), [doc, m, media])
  if (!m.props.geo) want(around(m), 'around')
  if (!hint) return null
  const { photo, geo, place, minutes } = hint, at = parseGeo(geo ?? '')
  // the known place next to it, at most some 100 m away
  const near = place ?? (at && livePlaces(doc).map((p) => ({ id: p.id, off: p.geo ? Math.hypot(p.geo[1] - at[1], (p.geo[0] - at[0]) * Math.cos((at[1] * Math.PI) / 180)) : 1 })).sort((a, b) => a.off - b.off).find((p) => p.off < 0.001)?.id)
  return (
    <Group>
      <div className="flex items-center gap-3 px-3 py-2">
        <button className="shrink-0" title={tr('photoPanel.show-photo')} onClick={(e) => showPhoto(photo.id, { from: e.currentTarget })}>
          <MediaCrop m={photo} size={44} className="size-11 rounded-lg" />
        </button>
        <RowText title={near ? placeTitle(placeInfo(doc, near)) : tr('photoPanel.same-place')} sub={<>{minutes === undefined ? tr('photoPanel.similar-photo') : minutes ? tr('photoPanel.minutes-apart', { minutes }) : tr('photoPanel.at-same-time')}</>} />
        <button className={cn(round, 'text-muted-foreground hover:bg-muted')} title={tr('common.other-place')} aria-label={tr('common.other-place')} onClick={() => patchMedia(m.id, { by: user, props: { notAt: [...(m.props.notAt ?? []), photo.id] } })}>
          <X className="size-4.5" />
        </button>
        <button className={cn(round, 'bg-blue-600 text-white')} title={tr('photoPanel.use-place')} aria-label={tr('photoPanel.use-place')} onClick={() => patchMedia(m.id, { by: user, props: geo ? { geo } : {}, links: place ? [{ id: uid(), thing: place }] : [] })}>
          <Check className="size-4.5" />
        </button>
      </div>
    </Group>
  )
}

/** Where it was taken; without a spot of its own that of the place it shows. */
function Where({ m }: { m: Media }) {
  const { doc, user } = useApp()
  const geo = parseGeo(m.props.geo ?? '')
  const linked = geo ? undefined : m.links.map((l) => resolveWho(doc, l.thing)).find((id) => kindOf(getThing(doc, id)) === KIND.place)
  const info = linked ? placeInfo(doc, linked) : undefined
  const setGeo = (geo: string) => patchMedia(m.id, { by: user, props: { geo: geo || null } })
  const sheet = laid(m), show = useShowSheet()
  if (isPdf(m) && !geo && !sheet)
    return m.deletedAt ? null : (
      <Group title={tr('common.map')}>
        <SheetRows m={m} />
      </Group>
    )
  if (!hasPicture(m) && !geo && !sheet) return null
  return (
    <>
      <h3 className="mx-6 mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{isPdf(m) ? tr('common.map') : tr('photoPanel.taken-at')}</h3>
      <PlaceSpot place={info ?? { name: '', parts: {}, geo }} mark="" onGeo={setGeo} fixed={isPdf(m)} sheet={sheet} onSheet={show} />
      {!geo && !info && !isPdf(m) && <SamePlace m={m} />}
      <Group>
        {geo && (
          <div className="flex items-center">
            <div className="min-w-0 flex-1">
              <GeoRow place={{ name: '', parts: {}, geo }} onGeo={setGeo} />
            </div>
            <button className={cn(round, 'mr-1.5 text-muted-foreground hover:bg-muted')} title={tr('photoPanel.taken-at-remove')} aria-label={tr('photoPanel.taken-at-remove')} onClick={() => setGeo('')}>
              <X className="size-4" />
            </button>
          </div>
        )}
        <SheetRows m={m} />
      </Group>
    </>
  )
}

/** Camera and file at a glance, like Apple's. */
function Camera({ m }: { m: Media }) {
  const c = m.props.camera ?? {}
  const name = [c.make && !c.model?.toLowerCase().startsWith(c.make.toLowerCase()) ? c.make : '', c.model].filter(Boolean).join(' ')
  const lens = c.lens?.replace(c.model ?? ' ', '').trim()
  const values = [c.iso && `ISO ${c.iso}`, (c.focal35 ?? c.focal) && `${number(Math.round(c.focal35 ?? c.focal!))} mm`, c.aperture && `ƒ${number(c.aperture)}`, c.exposure && `${c.exposure.replace(/\s*s(ec)?$/, '')} s`, c.flash && tr('photoPanel.flash')].filter(Boolean) as string[]
  const size = m.w && m.h ? [isVideo(m) ? length(m.props.video?.seconds) : `${number((m.w * m.h) / 1e6)} MP`, `${m.w} × ${m.h}`] : []
  return (
    <>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{name || (isPicture(m) ? tr('photoPanel.no-camera') : isVideo(m) ? tr('common.video') : tr('common.file'))}</span>
        <span className="shrink-0 rounded-full bg-foreground/10 px-2.5 py-0.5 text-2xs leading-4 font-medium">{fileType(m)}</span>
      </div>
      <div className="px-3 py-2 text-sm text-muted-foreground">
        {lens && <p className="truncate">{lens}</p>}
        <p>{[...size, bytes(sizeNow(m))].filter(Boolean).join(' · ')}</p>
      </div>
      {values.length > 0 && (
        <div className="flex divide-x py-2.5 text-center text-xs text-muted-foreground tabular-nums">
          {values.map((v) => (
            <span key={v} className="min-w-0 flex-1 px-1 py-0.5 whitespace-nowrap">
              {v}
            </span>
          ))}
        </div>
      )}
    </>
  )
}

const GROUPS: Record<string, string> = { file: tr('common.file'), exif: 'EXIF', iptc: 'IPTC', xmp: 'XMP', icc: tr('photoPanel.colour-profile'), jfif: 'JFIF', pngFile: 'PNG', pngText: 'PNG-Text', png: 'PNG', composite: tr('photoPanel.calculated'), riff: 'RIFF', gif: 'GIF', mpf: 'MPF', photoshop: tr('photoPanel.photoshop') }

/** Really everything the file says about itself. */
function Everything({ m }: { m: Media }) {
  const [tags, setTags] = useState<{ id: string; list: ExifTag[] } | null>(null)
  useEffect(() => {
    let alive = true
    loadExif(m.id).then(
      (list) => alive && setTags({ id: m.id, list }),
      () => alive && setTags({ id: m.id, list: [] }),
    )
    return () => {
      alive = false
    }
  }, [m.id, m.ready])
  const own: [string, string][] = [
    [tr('common.name'), m.name],
    [tr('common.type'), m.mime],
    [tr('photoPanel.size'), tr('photoPanel.n-bytes', { n: bytes(m.size), n2: m.size.toLocaleString(locale) })],
    ...(m.w ? [[tr('photoPanel.dimensions'), `${m.w} × ${m.h} px`] as [string, string]] : []),
    ...(m.props.source ? [[tr('photoPanel.source'), `${m.props.source.service}, ${m.props.source.user}`] as [string, string]] : []),
    [tr('photoPanel.checksum'), wholeSum(m) ?? m.hash],
    ['ID', m.id],
  ]
  const groups = new Map<string, [string, string][]>()
  for (const [group, name, value] of tags?.id === m.id ? tags.list : []) {
    const list = groups.get(group) ?? []
    groups.set(group, list)
    list.push([name, value])
  }
  return (
    <>
      <Tags title={tr('common.file')} rows={own} />
      {[...groups].map(([group, rows]) => (
        <Tags key={group} title={GROUPS[group] ?? group} rows={rows} />
      ))}
    </>
  )
}
const Tags = ({ title, rows }: { title: string; rows: [string, string][] }) => (
  <Group title={title}>
    {rows.map(([name, value], i) => (
      <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-1.5 text-xs select-text">
        <span className="break-words text-muted-foreground">{name}</span>
        <span className="break-words">{value}</span>
      </div>
    ))}
  </Group>
)
