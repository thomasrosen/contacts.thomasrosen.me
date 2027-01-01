import type { Config } from '../archive/config'
import type { Change, Line, Report } from '../archive/main'

/*
 * What the app for the computer (Electron, desktop/) gives the page in its window: this page is the
 * website as in every browser, and with this it can also look after the server on this computer.
 */

/** What is set for the app itself, not for its server. */
export type AppSettings = {
  /** false: photos and files stay in the cloud, there is no server here */
  server: boolean
  /** opens by itself when somebody signs in to the computer; without a window */
  atLogin: boolean
}
/** `ready`: there is one, and it waits until somebody takes it; before 1.9.0 it was loaded by then. */
export type Update = { phase: 'none' | 'loading' | 'ready' | 'failed' | /** the app itself is too old for it */ 'app-too-old'; version?: string; /** there is a newer app, which has to be downloaded (scripts/appKey.ts); this one goes on working */ newApp?: boolean; /** when it was last looked for */ at?: number }
export type DesktopState = {
  settings: AppSettings
  /** undefined as long as the server did not say anything */
  report?: Omit<Report, 'status'>
  version: string
  commit: string
  shell: number
  update: Update
  /** the app itself can be replaced by a newer one from here (sparkle.ts); else it has to be downloaded */
  takesApp?: boolean
  platform: string
  /** the settings were asked for in a menu */
  open?: boolean | 'updates'
}
export type Doing = 'scan' | 'restart' | 'pause' | 'resume' | 'trust' | 'new-database' | 'show-folder' | 'search-update' | 'take-update' | /** opens the window for a newer app */ 'take-app' | /** the settings are open now */ 'opened'
export type Desktop = {
  state(): Promise<DesktopState>
  onState(f: (s: DesktopState) => void): () => void
  /** undefined: nothing chosen */
  chooseFolder(now?: string): Promise<string | undefined>
  /** Whether there are files in it already, whose folders would get lost; an app before 1.9.0 can't tell. */
  asksToSort?(folder: string): Promise<boolean>
  /** '' when it worked, else why not, already in words */
  setServer(change: Change): Promise<string>
  setApp(change: Partial<AppSettings>): Promise<void>
  do(what: Doing): Promise<void>
  /** Two fingers turn on the trackpad, which Chromium keeps from a page: by so many degrees, counter-clockwise; 0 when they are done. Only on a Mac, and not in an app before 2.10.0. */
  onRotate?(f: (degrees: number) => void): () => void
  /** Lets this page in to the server on this computer, without its password. */
  ticket(): Promise<string>
}
export type { Change, Config, Line }

export const CHANNEL = 'contacts-desktop'
export const STATE = 'contacts-desktop-state'
export const ROTATE = 'contacts-desktop-rotate'
