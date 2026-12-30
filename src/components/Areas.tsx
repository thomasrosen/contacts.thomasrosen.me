import { useState } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { chooseWorking, working } from '@/hooks/useAreas'
import { useDocVersion } from '@/hooks/useY'
import { tr, type Key } from '@/i18n'
import { cn } from '@/lib/utils'
import { AREA_COLORS, areaInfo, areasIn, changeArea, createArea, ownerOf, setMember, type AreaInfo } from '@/model/areas/list'
import { mayWrite } from '@/model/areas/rights'
import { atLeast, MAIN, RIGHTS, type Right } from '@/model/areas/scope'
import { areasOf, displayName, getThing, liveThings } from '@/model/ops'
import { KIND } from '@/model/schema'
import { useAccounts } from './Accounts'
import { AreaSign } from './AreaSign'
import { Group } from './Grouped'
import { HelpButton } from './Help'
import { ListRow, RowText } from './ListRow'
import { PersonPicker } from './PersonPicker'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { ThingIcon } from './photo/things'

/*
 * The areas: everything that is entered lies in at least one, and only who is in an area sees what is in
 * it. Here is the list of those somebody is in, and for each its name, colour and people with what they
 * may do. What an area is and what the roles can: src/help (`areas`), which the small sign opens.
 */

const ROLE: Record<Right, Key> = { moderate: 'areas.role-moderate', write: 'areas.role-write', read: 'areas.role-read' }
const ROLE_ABOUT: Record<Right, Key> = { moderate: 'areas.role-moderate-about', write: 'areas.role-write-about', read: 'areas.role-read-about' }
const ROLES = [...RIGHTS].reverse()

/** What an area is called: its name, or the words the app has for the first one and for one's own. */
export function areaName(doc: Y.Doc, a: Pick<AreaInfo, 'id' | 'name'>, me: string): string {
  if (a.name) return a.name
  if (a.id === MAIN) return tr('areas.first')
  const owner = ownerOf(a.id)
  if (!owner) return tr('areas.unnamed')
  return owner === me ? tr('areas.own') : tr('areas.own-of', { name: displayName(getThing(doc, owner)) })
}

/** `page`: an area (its id), 'new', or nothing for the list. */
const useOpen = create<{ open: boolean; page?: string }>(() => ({ open: false }))
export const openAreas = (page?: string) => useOpen.setState({ open: true, page })
const go = (page?: string) => useOpen.setState({ page })
const close = () => useOpen.setState({ open: false })

/** Name and colour, for a new area and for one that is there. */
function AreaForm({ name, color, placeholder, onName, onColor }: { name: string; color: string; placeholder: string; onName: (name: string) => void; onColor: (color: string) => void }) {
  return (
    <Group>
      <div className="grid gap-3 px-3 py-3">
        <Input aria-label={tr('areas.name')} placeholder={placeholder} defaultValue={name} maxLength={60} onBlur={(e) => onName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <div role="radiogroup" aria-label={tr('areas.color')} className="flex flex-wrap gap-2">
          {AREA_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={c} onClick={() => onColor(c)} className="flex size-8 items-center justify-center rounded-xs text-white" style={{ background: c }}>
              {c === color && <Check className="size-4" bold />}
            </button>
          ))}
        </div>
      </div>
    </Group>
  )
}

/** What each role can, where roles are given. The sign opens the whole explanation. */
export function RolesAbout({ onOpen }: { onOpen?: () => void }) {
  return (
    <Group title={tr('areas.roles')} action={<HelpButton id="areas" size="sm" onOpen={onOpen} />}>
      {ROLES.map((r) => (
        <div key={r} className="px-3 py-2">
          <RowText wrap title={tr(ROLE[r])} sub={<span className="whitespace-normal">{tr(ROLE_ABOUT[r])}</span>} />
        </div>
      ))}
    </Group>
  )
}

function NewArea({ onDone }: { onDone: (id: string) => void }) {
  const { doc, user } = useApp(), used = areasIn(doc).map((a) => a.color)
  const [name, setName] = useState(''), [color, setColor] = useState(() => [...AREA_COLORS].sort((a, b) => used.filter((c) => c === a).length - used.filter((c) => c === b).length)[0])
  return (
    <>
      <AreaForm name={name} color={color} placeholder={tr('areas.name')} onName={setName} onColor={setColor} />
      <p className="mx-6 mb-4 text-sm text-muted-foreground">{tr('areas.new-about')}</p>
      <div className="mx-3 mb-4 grid">
        <Button onClick={() => onDone(createArea(doc, user, { name, color }))}>{tr('areas.create')}</Button>
      </div>
    </>
  )
}

function AreaPage({ id, onClose }: { id: string; onClose: () => void }) {
  const { doc, user } = useApp(), [accounts] = useAccounts(), [why, setWhy] = useState('')
  useDocVersion(doc)
  const a = areaInfo(doc, id), moderates = a.right === 'moderate', count = liveThings(doc).filter(([, t]) => areasOf(t).includes(id)).length
  const nameOf = (person: string) => displayName(getThing(doc, person))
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
        <AreaForm key={id} name={a.name} color={a.color} placeholder={areaName(doc, { id, name: '' }, user)} onName={(name) => changeArea(doc, id, { name })} onColor={(color) => changeArea(doc, id, { color })} />
      ) : (
        <p className="mx-6 mb-4 text-sm text-muted-foreground">{tr('areas.yours', { role: tr(ROLE[a.right ?? 'read']) })}</p>
      )}
      <p className="mx-6 mb-4 text-sm text-muted-foreground">
        {id === MAIN ? tr('areas.first-about') : ownerOf(id) === user && a.members.length < 2 ? tr('areas.own-about') : tr('areas.about')} {tr('areas.things-n', { n: count })}
      </p>
      <Group title={tr('areas.people')}>
        {a.members.map((m) => (
          <div key={m.person} className="flex items-center gap-3 px-3 py-2">
            <ThingIcon id={m.person} size={36} />
            <RowText title={nameOf(m.person)} sub={accounts && !accounts.accounts.some((x) => x.person === m.person) ? tr('areas.no-account') : undefined} />
            {moderates ? (
              <DropdownMenu>
                <DropdownMenuTrigger className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted-foreground hover:bg-muted" aria-label={tr('areas.role-of', { name: nameOf(m.person) })}>
                  {tr(ROLE[m.right])} <ChevronDown className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <MenuRadioGroup value={m.right} onValueChange={(r) => give(m.person, r as Right)}>
                    {ROLES.map((r) => (
                      <MenuRadioItem key={r} value={r}>
                        {tr(ROLE[r])}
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
              <span className="shrink-0 text-sm text-muted-foreground">{tr(ROLE[m.right])}</span>
            )}
          </div>
        ))}
        {moderates && <PersonPicker label={tr('areas.member-add')} exclude={a.members.map((m) => m.person)} kinds={[KIND.person]} onPick={(person) => give(person, 'read')} />}
      </Group>
      {why && <p role="alert" className="mx-6 mb-4 text-sm text-destructive">{why}</p>}
      <RolesAbout onOpen={onClose} />
    </>
  )
}

function AreaList({ onOpen }: { onOpen: (page: string) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const areas = areasIn(doc), now = working(doc), writable = areas.filter((a) => mayWrite(doc, a.id) && atLeast(a.right, 'write'))
  return (
    <>
      <p className="mx-6 mb-4 text-sm text-muted-foreground">{tr('areas.list-about')}</p>
      <Group>
        {areas.map((a) => (
          <ListRow key={a.id} onClick={() => onOpen(a.id)} className="py-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center">
              <AreaSign colors={[a.color]} size="lg" />
            </span>
            <RowText title={areaName(doc, a, user)} sub={tr('areas.row', { role: tr(ROLE[a.right ?? 'read']), n: a.members.length })} />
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
              <span className="min-w-0 flex-1 font-medium">{tr('areas.work-in')}</span>
              <span className={cn('flex min-w-0 items-center gap-2 text-muted-foreground')}>
                <AreaSign colors={[areaInfo(doc, now).color]} size="md" />
                <span className="truncate">{areaName(doc, areaInfo(doc, now), user)}</span>
              </span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <MenuRadioGroup value={now} onValueChange={(id) => chooseWorking(doc, String(id))}>
                {writable.map((a) => (
                  <MenuRadioItem key={a.id} value={a.id}>
                    <AreaSign colors={[a.color]} size="md" /> {areaName(doc, a, user)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <p className="px-3 pb-2.5 text-xs text-muted-foreground">{tr('areas.work-in-about')}</p>
        </Group>
      )}
    </>
  )
}

/** The list of areas, or one of them. */
export function Areas({ page, onPage: open = go, onClose = close }: { page?: string; onPage?: (page?: string) => void; onClose?: () => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const area = page && page !== 'new' ? areaInfo(doc, page) : undefined
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          page ? (
            <RoundButton title={tr('common.back')} onClick={() => open()}>
              <ChevronLeft />
            </RoundButton>
          ) : (
            <RoundButton title={tr('common.close')} onClick={onClose}>
              <X />
            </RoundButton>
          )
        }
        title={area ? areaName(doc, area, user) : page === 'new' ? tr('areas.add') : tr('areas.title')}
        right={!page && <HelpButton id="areas" onOpen={onClose} />}
      />
      <div key={page} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
        {area ? <AreaPage id={area.id} onClose={onClose} /> : page === 'new' ? <NewArea onDone={open} /> : <AreaList onOpen={open} />}
      </div>
    </div>
  )
}

/** Opened in the settings. */
export function AreasDialog() {
  const { open, page } = useOpen()
  return (
    <SheetDialog open={open} onOpenChange={(o) => (o ? openAreas() : close())} label={tr('areas.title')}>
      {open && <Areas page={page} />}
    </SheetDialog>
  )
}
