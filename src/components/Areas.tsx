import { useState } from 'react'
import { create } from 'zustand'
import { ChevronDown, ChevronLeft, ChevronRight, Eye, Pencil, Plus, Shield, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '@/components/ui/menu'
import { useWorkingAreas, WorkingChoices } from '@/components/WorkingAreas'
import { useApp } from '@/context'
import { sayNote } from '@/hooks/useAreas'
import { useDocVersion } from '@/hooks/useY'
import { tr, type Key } from '@/i18n'
import { cn } from '@/lib/utils'
import { areaName } from '@/model/areaNames'
import { AREA_COLORS, areaInfo, areasIn, changeArea, createArea, ownerOf, setMember, type Member } from '@/model/areas/list'
import { viewerOf } from '@/model/areas/rights'
import { MAIN, RIGHTS, type Right } from '@/model/areas/scope'
import { docTitle } from '@/model/documents'
import { knownMedia } from '@/model/mediaStore'
import { areasOf, countByKind, displayName, getThing, liveThings, propValue } from '@/model/ops'
import { entryOf, type Entry } from '@/model/picks'
import { KIND } from '@/model/schema'
import type { AllWay } from '@/model/areas/all'
import { useAccounts } from './Accounts'
import { AreaAll, AreaAllRows, allTitle } from './AreaAll'
import { AreaName, RightIcon } from './AreaLine'
import { putIntoArea } from './AreaPicker'
import { AreaSign } from './AreaSign'
import { Notice } from './Notice'
import { CopyRow } from './CopyRow'
import { FormRow } from './FormRows'
import { Group } from './Grouped'
import { HelpButton } from './Help'
import { LabelField } from './LabelField'
import { ListRow, RowText } from './ListRow'
import { ColorField } from './MarkFields'
import { PersonPicker } from './PersonPicker'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { ThingIcon } from './photo/things'

/*
 * The areas: everything that is entered lies in at least one, and only who is in an area sees what is in
 * it. Here is the list of those somebody is in, and for each its name, colour and people with what they
 * may do. What an area is and what the roles can: docs (`areas`), which the small sign opens.
 */

const ROLE: Record<Right, Key> = { moderate: 'areas.role-moderate', write: 'areas.role-write', read: 'areas.role-read' }
const ROLE_ABOUT: Record<Right, Key> = { moderate: 'areas.role-moderate-about', write: 'areas.role-write-about', read: 'areas.role-read-about' }
const ROLE_ICON = { read: Eye, write: Pencil, moderate: Shield } satisfies Record<Right, unknown>
/** A role with its sign before it. */
function Role({ right, className }: { right: Right; className?: string }) {
  const Icon = ROLE_ICON[right]
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <Icon className="size-4 shrink-0" /> {tr(ROLE[right])}
    </span>
  )
}

/** What an area is called: its name, or the words the app has for the first one and for one's own. */
/** What a new area gets right away: things, photos and files by their id, and single entries. */
type Into = { ids?: string[]; files?: string[]; entries?: Entry[] }
/** `page`: an area (its id), 'new', or nothing for the list. */
const useOpen = create<{ open: boolean; page?: string; add?: Into }>(() => ({ open: false }))
export const openAreas = (page?: string, add?: Into) => useOpen.setState({ open: true, page, add })
const go = (page?: string) => useOpen.setState({ page, add: undefined })
const close = () => useOpen.setState({ open: false })

/** Name and colour, for a new area and for one that is there. The name can be given in several languages. */
function AreaForm({ names, color, placeholder, onNames, onColor }: { names: Record<string, string>; color: string; placeholder: string; onNames: (texts: Record<string, string>, main: string) => string; onColor: (color: string) => void }) {
  return (
    <Group>
      <FormRow label={tr('areas.name')} top>
        <LabelField label={tr('areas.name')} placeholder={placeholder} maxLength={60} value={Object.values(names)[0] ?? ''} onChange={() => {}} kept={{ texts: names, set: onNames }} />
      </FormRow>
      <FormRow label={tr('areas.color')} top>
        <ColorField value={color} colors={AREA_COLORS} onChange={onColor} />
      </FormRow>
    </Group>
  )
}

/** What each role can, where roles are given: from the least to the most. The sign opens the whole explanation. */
export function RolesAbout({ onOpen }: { onOpen?: () => void }) {
  return (
    <Group title={tr('areas.roles')} action={<HelpButton id="areas" size="sm" onOpen={onOpen} />}>
      {RIGHTS.map((r) => {
        const Icon = ROLE_ICON[r]
        return (
          <div key={r} className="flex items-start gap-3 px-3 py-2">
            <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <RowText wrap title={tr(ROLE[r])} sub={<span className="whitespace-normal">{tr(ROLE_ABOUT[r])}</span>} />
          </div>
        )
      })}
    </Group>
  )
}

/** Who is in an area and with which role. Whoever looks comes first and is marked. `give`: roles can be changed and people added. */
function Members({ members, fixed, give }: { members: Member[]; /** whose role stays as it is */ fixed?: string; give?: (person: string, right: Right | undefined) => void }) {
  const { doc, user } = useApp(), [accounts] = useAccounts()
  const nameOf = (person: string) => displayName(getThing(doc, person))
  return (
    <Group title={tr('areas.people')}>
      {[...members].sort((a, b) => Number(b.person === user) - Number(a.person === user)).map((m) => (
        <div key={m.person} className={cn('flex items-center gap-3 px-3 py-2', m.person === user && 'bg-foreground/5')}>
          <ThingIcon id={m.person} size={36} />
          <RowText
            title={
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate">{nameOf(m.person)}</span>
                {m.person === user && <span className="shrink-0 rounded-full bg-foreground px-1.5 py-px text-2xs font-medium text-background">{tr('areas.you')}</span>}
              </span>
            }
            sub={accounts && !accounts.accounts.some((x) => x.person === m.person) ? tr('areas.no-account') : undefined}
          />
          {give && m.person !== fixed ? (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted-foreground hover:bg-muted" aria-label={tr('areas.role-of', { name: nameOf(m.person) })}>
                <Role right={m.right} /> <ChevronDown className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <MenuRadioGroup value={m.right} onValueChange={(r) => give(m.person, r as Right)}>
                  {RIGHTS.map((r) => (
                    <MenuRadioItem key={r} value={r}>
                      <Role right={r} />
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
                <MenuSeparator />
                <MenuItem variant="destructive" onClick={() => give(m.person, undefined)}>
                  <X /> {tr('areas.member-remove')}
                </MenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Role right={m.right} className="shrink-0 px-2 text-sm text-muted-foreground" />
          )}
        </div>
      ))}
      {give && <PersonPicker label={tr('areas.member-add')} exclude={members.map((m) => m.person)} kinds={[KIND.person]} onPick={(person) => give(person, 'read')} />}
    </Group>
  )
}

function NewArea({ add: { ids = [], files = [], entries = [] } = {}, onDone }: { add?: Into; onDone: (id: string) => void }) {
  const { doc, user } = useApp(), used = areasIn(doc).map((a) => a.color)
  const [names, setNames] = useState<{ texts: Record<string, string>; main: string }>({ texts: {}, main: '' })
  const [color, setColor] = useState(() => [...AREA_COLORS].sort((a, b) => used.filter((c) => c === a).length - used.filter((c) => c === b).length)[0])
  // who is to be in it from the start; whoever makes it moderates it
  const [others, setOthers] = useState<Member[]>([])
  const give = (person: string, right: Right | undefined) => setOthers((o) => [...o.filter((m) => m.person !== person), ...(right ? [{ person, right }] : [])])
  const members: Member[] = [{ person: user, right: 'moderate' }, ...others]
  const things = ids.filter((id) => getThing(doc, id)), values = entries.flatMap((e) => entryOf(doc, e) ?? []).map(propValue)
  const create = () =>
    doc.transact(() => {
      const id = createArea(doc, user, { names: names.texts, lang: names.main, color })
      for (const m of others) setMember(doc, id, m.person, m.right)
      void putIntoArea(doc, user, id, { ids: things, files, entries }).catch(() => sayNote('failed'))
      onDone(id)
    })
  const with_ = [things.length > 3 ? countByKind(doc, things) : things.map((x) => displayName(getThing(doc, x))).join(', '), values.slice(0, 3).join(', ') + (values.length > 3 ? ' …' : ''), files.length === 1 && knownMedia(files[0]) ? docTitle(knownMedia(files[0])!) : files.length ? tr('screenDrop.n-files', { n: files.length }) : ''].filter(Boolean).join(', ')
  return (
    <>
      <AreaForm names={names.texts} color={color} placeholder={areaName(doc, { id: '', name: '', members }, user)} onNames={(texts, main) => (setNames({ texts, main }), texts[main] ?? '')} onColor={setColor} />
      <Members members={members} fixed={user} give={give} />
      <p className="mx-6 mb-4 text-sm text-muted-foreground">
        {tr('areas.new-about')} {with_ && tr('areas.new-with', { what: with_ })}
      </p>
      <div className="mx-3 mb-4 grid">
        <Button onClick={create}>{tr('areas.create')}</Button>
      </div>
    </>
  )
}

function AreaPage({ id, onAll, onClose }: { id: string; onAll: (way: AllWay) => void; onClose: () => void }) {
  const { doc, user } = useApp(), [why, setWhy] = useState('')
  useDocVersion(doc)
  const a = areaInfo(doc, id), moderates = a.right === 'moderate', count = liveThings(doc).filter(([, t]) => areasOf(t).includes(id)).length
  const give = (person: string, right: Right | undefined) => {
    try {
      setWhy('')
      setMember(doc, id, person, right)
    } catch {
      setWhy(tr('areas.needs-moderator'))
    }
  }
  return (
    <>
      {moderates ? (
        <AreaForm key={id} names={a.names} color={a.color} placeholder={areaName(doc, { ...a, name: '' }, user)} onNames={(names, lang) => (changeArea(doc, id, { names, lang }), areaInfo(doc, id).name)} onColor={(color) => changeArea(doc, id, { color })} />
      ) : (
        <p className="mx-6 mb-4 text-sm text-muted-foreground">{tr('areas.yours', { role: tr(ROLE[a.right ?? 'read']) })}</p>
      )}
      <p className="mx-6 mb-4 text-sm text-muted-foreground">
        {id === MAIN ? tr('areas.first-about') : ownerOf(id) === user && a.members.length < 2 ? tr('areas.own-about') : tr('areas.about')} {tr('areas.things-n', { n: count })}
      </p>
      {!!viewerOf(doc)?.admin && !a.members.some((m) => m.person === user) && <Notice className="mx-3 mb-4">{tr('areas.admin-here')}</Notice>}
      <Members members={a.members} give={moderates ? give : undefined} />
      {why && <p role="alert" className="mx-6 mb-4 text-sm text-destructive">{why}</p>}
      <AreaAllRows id={id} onOpen={onAll} />
      <RolesAbout onOpen={onClose} />
      <div className="mx-3 mb-4">
        <CopyRow label={tr('areas.id')} value={id} />
      </div>
    </>
  )
}

function AreaList({ onOpen }: { onOpen: (page: string) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const areas = areasIn(doc), { all: writable, chosen } = useWorkingAreas(), admin = !!viewerOf(doc)?.admin
  return (
    <>
      <p className="mx-6 mb-4 text-sm text-muted-foreground">{tr('areas.list-about')}</p>
      {admin && <Notice className="mx-3 mb-4">{tr('areas.admin-about')}</Notice>}
      <Group>
        {areas.map((a) => (
          <ListRow key={a.id} onClick={() => onOpen(a.id)} className="py-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center">
              <AreaSign colors={[a.color]} size="lg" />
            </span>
            <RowText title={<AreaName area={a} />} sub={tr('areas.row', { role: admin && !a.members.some((m) => m.person === user) ? tr('accounts.admin') : tr(ROLE[a.right ?? 'read']), n: a.members.length })} />
            {a.right && <RightIcon right={a.right} />}
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </ListRow>
        ))}
        <ListRow onClick={() => onOpen('new')} className="py-2.5 text-primary">
          <span className="flex size-9 shrink-0 items-center justify-center">
            <Plus className="size-5" />
          </span>
          <RowText title={tr('areas.add')} />
        </ListRow>
      </Group>
      {writable.length > 1 && (
        <Group>
          <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50">
              <span className="shrink-0 font-medium">{tr('areas.work-in')}</span>
              <span className="flex min-w-0 flex-1 items-center justify-end gap-2 text-muted-foreground">
                <AreaSign colors={chosen.map((a) => a.color)} size="md" />
                <span className="truncate">{chosen.map((a) => areaName(doc, a, user)).join(' · ')}</span>
              </span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <WorkingChoices />
            </DropdownMenuContent>
          </DropdownMenu>
          <p className="px-3 pb-2.5 text-xs text-muted-foreground">{tr('areas.work-in-about')}</p>
        </Group>
      )}
    </>
  )
}

/** The list of areas, or one of them. */
export function Areas({ page, add, onPage: open = go, onClose = close }: { page?: string; /** what a new area gets right away */ add?: Into; onPage?: (page?: string) => void; onClose?: () => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  // "familie/move": what is done with everything in an area is a page behind the one of the area
  const [at, way] = (page?.split('/') ?? []) as [string?, AllWay?], area = at && at !== 'new' ? areaInfo(doc, at) : undefined
  const [said, setSaid] = useState('')
  const go = (to?: string) => (setSaid(''), open(to))
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          page ? (
            <RoundButton title={tr('common.back')} onClick={() => go(way && at)}>
              <ChevronLeft />
            </RoundButton>
          ) : (
            <RoundButton title={tr('common.close')} onClick={onClose}>
              <X />
            </RoundButton>
          )
        }
        title={way ? allTitle(way) : area ? areaName(doc, area, user) : page === 'new' ? tr('areas.add') : tr('areas.title')}
        right={!page && <HelpButton id="areas" onOpen={onClose} />}
      />
      <div key={page} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
        {said && <p role="status" className="mx-3 mb-4 rounded-xl bg-primary/10 p-3 text-sm">{said}</p>}
        {area && way ? (
          <AreaAll id={area.id} way={way} onNew={() => go('new')} onDone={(what) => (open(way === 'delete' ? undefined : area.id), setSaid(what))} />
        ) : area ? (
          <AreaPage id={area.id} onAll={(w) => go(`${area.id}/${w}`)} onClose={onClose} />
        ) : page === 'new' ? (
          <NewArea add={add} onDone={go} />
        ) : (
          <AreaList onOpen={go} />
        )}
      </div>
    </div>
  )
}

/** Opened in the settings. */
export function AreasDialog() {
  const { open, page, add } = useOpen()
  return (
    <SheetDialog open={open} onOpenChange={(o) => (o ? openAreas() : close())} label={tr('areas.title')}>
      {open && <Areas page={page} add={add} />}
    </SheetDialog>
  )
}
