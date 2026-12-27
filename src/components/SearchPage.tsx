import { useRef } from 'react'
import { useApp } from '@/context'
import { useUi } from '@/state/ui'
import { AllFinds, RecentFinds, SearchHelp } from './Finds'

/** The search as a view: everything that is found, and before that the last searches and what can be typed. */
export function SearchPage() {
  const { filter, setFilter, compact } = useApp()
  const box = useRef<HTMLDivElement>(null)
  const focus = () => (compact ? useUi.getState().set({ searching: true }) : document.querySelector<HTMLInputElement>('[data-search-field]')?.focus())
  const write = (query: string) => {
    setFilter({ ...filter, query })
    box.current?.scrollTo({ top: 0 })
  }
  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div ref={box} className="group/finds h-full overflow-y-auto overscroll-contain" data-finds data-page style={{ paddingTop: 'calc(var(--toolbar-top) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
        <div className="mx-auto max-w-2xl px-1.5">
          <AllFinds onWrite={focus}>
            <RecentFinds onDone={() => {}} onWrite={write} />
            <SearchHelp onWrite={write} />
          </AllFinds>
        </div>
      </div>
    </div>
  )
}
