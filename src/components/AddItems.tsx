import { lazy, Suspense, useEffect, useState } from 'react'
import { create } from 'zustand'
import { Building, CalendarPlus, Checklist, ChefHat, FilePlus, FileUp, Handyman, ImagePlus, MapPinPlus, Mic, StickyNote, TextBox, UserPlus } from '@/components/icons'
import { MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { areaName } from '@/model/areaNames'
import { areasIn } from '@/model/areas/list'
import { mayWrite } from '@/model/areas/rights'
import { intoAreas } from '@/model/areas/route'
import { askChatReady, useChatReady } from '@/model/chatReady'
import { createEvent } from '@/model/events'
import { createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { createTask } from '@/model/tasks'
import { useUi } from '@/state/ui'
import { AreaSign } from './AreaSign'
import { newComment } from './comments/commenting'
import { newGuide, newRecording, newText, pickDocuments } from './doc/add'
import { pickPhotos } from './pickPhotos'
import { PlaceAddDialog } from './PlaceAdd'
import { WorkingAreasMenu } from './WorkingAreas'
import { MenuHelp } from './Help'

/*
 * Everything that can be made new, as the lines of a menu: behind the plus, and on a right click on the
 * background of graph, map, family tree and organisation chart. There `into` says the areas that lie below:
 * what knows areas is made in them and stands first, under their names.
 */

const ChatWindow = lazy(() => import('./chat/ChatWindow').then((m) => ({ default: m.ChatWindow })))

/** The windows for a new place and for the chat outlive the menu they were asked for in. */
const useAdding = create<{ place?: { into?: string[] }; chat?: boolean }>(() => ({}))

/** Once in the app: the windows the lines open. */
export function AddDialogs() {
  const { place, chat } = useAdding()
  useEffect(() => void askChatReady(), [])
  return (
    <>
      {place && <PlaceAddDialog into={place.into} onClose={() => useAdding.setState({ place: undefined })} />}
      {chat && (
        <Suspense>
          <ChatWindow onClose={() => useAdding.setState({ chat: false })} />
        </Suspense>
      )}
    </>
  )
}

export function AddItems({ into }: { /** the areas what is new goes to; none: those that are worked in */ into?: string[] }) {
  const { doc, user, select, mainView } = useApp()
  const there = areasIn(doc).filter((a) => into?.includes(a.id) && mayWrite(doc, a.id)), ids = there.map((a) => a.id)
  const inAreas = <T,>(f: () => T) => (ids.length ? intoAreas(doc, ids, f) : f())
  const thing = (kind: string) => () => {
    // a filtered list would not show it
    useUi.getState().set({ view: 'all' })
    const id = inAreas(() => createThing(doc, user, kind))
    useUi.getState().set({ editThing: id })
    select({ kind: 'things', ids: [id] })
  }
  const items = [
    { key: '', label: tr('common.person'), icon: UserPlus, areas: true, add: thing(KIND.person) },
    { key: 'orgs', label: tr('common.org'), icon: Building, areas: true, add: thing(KIND.org) },
    { key: 'photos', label: tr('common.photos'), icon: ImagePlus, areas: true, add: () => pickPhotos(user, [], ids) },
    { key: 'documents', label: tr('common.file'), icon: FileUp, areas: true, add: () => void pickDocuments(user, [], ids) },
    { key: 'documents', label: tr('common.text'), icon: FilePlus, areas: true, add: () => void newText(user, [], ids) },
    { key: mainView === 'recipes' ? 'recipes' : 'documents', label: tr('guide.recipe'), icon: ChefHat, areas: true, add: () => void newGuide('recipe', user, [], ids) },
    { key: 'documents', label: tr('guide.howto'), icon: Handyman, areas: true, add: () => void newGuide('howto', user, [], ids) },
    { key: mainView === 'notes' ? 'notes' : 'documents', label: tr('common.note'), icon: StickyNote, add: (e: React.MouseEvent) => newComment({ on: '' }, e.currentTarget.getBoundingClientRect()) },
    { key: 'documents', label: tr('common.recording'), icon: Mic, areas: true, add: () => void newRecording(user, [], ids) },
    { key: 'events', label: tr('common.event'), icon: CalendarPlus, areas: true, add: () => select({ kind: 'event', id: inAreas(() => createEvent(doc, user)) }) },
    { key: 'tasks', label: tr('common.task'), icon: Checklist, areas: true, add: () => select({ kind: 'task', id: inAreas(() => createTask(doc, user)) }) },
    { key: 'places', label: tr('common.place'), icon: MapPinPlus, areas: true, add: () => useAdding.setState({ place: { into: ids.length ? ids : undefined } }) },
  ]
  const here = mainView === 'map' ? 'places' : mainView
  items.sort((a, b) => Number(b.key === here) - Number(a.key === here))
  const lines = (list: typeof items) =>
    list.map((i) => (
      <MenuItem key={i.label} onClick={i.add}>
        <i.icon /> {i.label}
      </MenuItem>
    ))
  // as it was when the menu opened: nothing in it moves while somebody is about to click
  const ready = useChatReady(), [withChat] = useState(ready)
  useEffect(() => void askChatReady(), [])
  const chat = withChat && (
    <>
      <MenuItem onClick={() => useAdding.setState({ chat: true })}>
        <TextBox /> {tr('chat.title')}
      </MenuItem>
      <MenuSeparator />
    </>
  )
  if (!there.length)
    return (
      <>
        {chat}
        {lines(items)}
        <WorkingAreasMenu />
        <MenuHelp id="what-it-can" />
      </>
    )
  return (
    <>
      {chat}
      <MenuGroup>
        <MenuLabel className="flex items-center gap-2">
          <AreaSign colors={there.map((a) => a.color)} size="md" />
          <span className="min-w-0 truncate">{tr('areas.new-in', { names: there.map((a) => areaName(doc, a, user)).join(' · ') })}</span>
        </MenuLabel>
        {lines(items.filter((i) => i.areas))}
      </MenuGroup>
      <MenuSeparator />
      {lines(items.filter((i) => !i.areas))}
      <MenuHelp id="what-it-can" />
    </>
  )
}
