import { Component as ReactComponent, use, useMemo, useState, type ReactNode } from 'react'
import { DemoCalendar } from './calendar/demo-calendar'
import { EVENTS, SOURCES } from './calendar/data'
import { I18nContext } from '@/components/calendar/lib/i18n'
import { Ctx, type AppCtx, type Selection } from '@/context'
import { setBook } from '@/model/documents'
import { CALENDAR_TEXTS } from '@/components/calendarTexts'
import { useCompact } from '@/hooks/useCompact'
import { useDocVersion } from '@/hooks/useY'
import { EMPTY_FILTER } from '@/model/filter'
import { ME, seed, type Seeded } from './data'

const seeded = seed()
export const useExamples = (): Seeded => use(seeded)

const nothing = () => {}

/** Everything a part of the app expects around it: the example address book, and an app that shows nothing else. */
export function Stage({ selection = { kind: 'none' }, children }: { selection?: Selection; children: ReactNode }) {
  const { sync } = useExamples(), compact = useCompact()
  const [filter, setFilter] = useState(EMPTY_FILTER), [picked, setPicked] = useState<string[]>([])
  useDocVersion(sync.doc)
  setBook(sync.doc)
  const ctx = useMemo<AppCtx>(
    () => ({
      doc: sync.doc, provider: sync.provider, status: sync.status, user: ME,
      selection, select: nothing, history: selection.kind === 'none' ? [] : [selection], sheetSnap: 'half', setSheetSnap: nothing, clickThing: nothing, side: 'main',
      view: 'all', setView: nothing, filter, setFilter,
      openCategories: nothing, openSocialServices: nothing, openRoles: nothing, openGenerations: nothing, openPlaceCategories: nothing, switchUser: nothing,
      compact, listOpen: false, setListOpen: nothing, mainView: 'contacts', setMainView: nothing, openMap: nothing, openTree: nothing, openOrgChart: nothing,
      picked, togglePick: (ids, on) => setPicked((now) => ((on ?? !ids.every((id) => now.includes(id))) ? [...new Set([...now, ...ids])] : now.filter((id) => !ids.includes(id)))), clearPicked: () => setPicked([]), clickGround: nothing,
    }),
    [sync, selection, compact, filter, picked],
  )
  return (
    <Ctx.Provider value={ctx}>
      <I18nContext value={CALENDAR_TEXTS}>
        <DemoCalendar events={EVENTS} sources={SOURCES}>
          {children}
        </DemoCalendar>
      </I18nContext>
    </Ctx.Provider>
  )
}

/** An example that breaks says so and leaves the others alone. */
export class Careful extends ReactComponent<{ name: string; children: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {}
  static getDerivedStateFromError = (error: unknown) => ({ error })
  render() {
    if (!this.state.error) return this.props.children
    return <p data-broken={this.props.name} className="text-xs text-destructive">{String(this.state.error)}</p>
  }
}
