import { createContext, useContext, type ReactNode } from 'react'
import { create } from 'zustand'

/*
 * Search and own picture (BottomBar), back and forward (StepsBar) stand over everything there is, also over dialogs: they are
 * no part of any view. What opens out of them must stand above them, so menus from in here get a place of their own (`useMenuHome`).
 */

const useHome = create<{ el: HTMLElement | null }>(() => ({ el: null }))
const setHome = (el: HTMLElement | null) => useHome.setState({ el })
const Inside = createContext(false)

/** Whether what is in it belongs to the top layer; a dialog opened from there does not. */
export const OnTop = ({ on = true, children }: { on?: boolean; children: ReactNode }) => <Inside.Provider value={on}>{children}</Inside.Provider>

/** Where menus and small windows are put: undefined is the page, as usual. */
// eslint-disable-next-line react/only-export-components
export function useMenuHome() {
  const el = useHome((s) => s.el)
  return useContext(Inside) && el ? el : undefined
}

export const TopLayer = ({ children }: { children: ReactNode }) => (
  <>
    {/* aria-live: only what has it stays there for screen readers while a dialog is open (markOthers of Base UI) */}
    <div aria-live="off" className="app-frame pointer-events-none z-110" data-top-layer>
      <OnTop>{children}</OnTop>
    </div>
    <div ref={setHome} aria-live="off" className="fixed top-0 left-0 z-111" />
  </>
)

// ---------------------------------------------------------------- dialogs below it

const open = new Set<() => void>()
/** How many are open. */
// eslint-disable-next-line react/only-export-components
export const useDialogs = create<{ n: number }>(() => ({ n: 0 }))
/** An open dialog says how it is closed. */
// eslint-disable-next-line react/only-export-components
export function dialogOpen(close: () => void) {
  open.add(close)
  useDialogs.setState({ n: open.size })
  return () => {
    open.delete(close)
    useDialogs.setState({ n: open.size })
  }
}
/** Whoever goes somewhere else from the top layer wants to see that, not the dialog over it. */
// eslint-disable-next-line react/only-export-components
export const closeDialogs = () => [...open].reverse().forEach((close) => close())

/** The photo stands there on its own, nothing over it: the only time the top layer is away. */
// eslint-disable-next-line react/only-export-components
export const useOnlyPicture = create<{ on: boolean }>(() => ({ on: false }))
