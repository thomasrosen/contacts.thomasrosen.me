import { contextBridge, ipcRenderer } from 'electron'
import { CHANNEL, ROTATE, STATE, type Desktop, type DesktopState } from './bridge'

/** Runs before the page, apart from it: gives it `window.contactsDesktop` and nothing else. The other side asks where a question comes from (main.ts). */
const ask = (what: string, ...args: unknown[]) => ipcRenderer.invoke(CHANNEL, what, ...args)
const desktop: Desktop = {
  state: () => ask('state') as Promise<DesktopState>,
  onState(f) {
    const hear = (_: unknown, s: DesktopState) => f(s)
    ipcRenderer.on(STATE, hear)
    return () => void ipcRenderer.off(STATE, hear)
  },
  chooseFolder: (now) => ask('chooseFolder', now) as Promise<string | undefined>,
  asksToSort: (folder) => ask('asksToSort', folder) as Promise<boolean>,
  setServer: (change) => ask('setServer', change) as Promise<string>,
  setApp: (change) => ask('setApp', change) as Promise<void>,
  do: (what) => ask('do', what) as Promise<void>,
  onRotate(f) {
    const hear = (_: unknown, degrees: number) => f(degrees)
    ipcRenderer.on(ROTATE, hear)
    return () => void ipcRenderer.off(ROTATE, hear)
  },
  ticket: () => ask('ticket') as Promise<string>,
}
contextBridge.exposeInMainWorld('contactsDesktop', desktop)
