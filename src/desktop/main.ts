import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, powerMonitor, session, shell as os, systemPreferences, Tray, type MenuItemConstructorOptions } from 'electron'
import { createHash, X509Certificate } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { certificateFile } from '../archive/certificate'
import { asksToSort } from '../archive/config'
import { locale, tr } from '../i18n'
import { CHANNEL, ROTATE, STATE, type AppSettings, type Change, type DesktopState, type Doing } from './bridge'
import { LocalServer } from './server'
import { startSparkle } from './sparkle'
import tray1 from './tray.png?inline'
import tray2 from './tray@2x.png?inline'
import trayColor1 from './tray-color.png?inline'
import trayColor2 from './tray-color@2x.png?inline'
import { Updates, type Shell } from './updates'

/*
 * The app for the computer: a window with the website, a symbol in the menu bar, and the server on this
 * computer (server.ts). The page is the same as in every browser and works without the internet for the
 * same reason, its service worker. Settings are a part of it (src/components/ServerSettings.tsx) and
 * reach this file through `window.contactsDesktop` (bridge.ts).
 *
 * The app goes on without a window, so that the server does; in the Dock it only is while there is one.
 * On Windows it is the same app: its symbol is beside the clock, and a click on it opens the window.
 */

/** only for trying it out, and only from this computer */
const given = process.env.CONTACTS_APP ?? ''
const trying = /^http:\/\/localhost:\d+$/.test(given)
const SITE = trying ? given : 'https://contacts.thomasrosen.me'
const mac = process.platform === 'darwin', windows = process.platform === 'win32'
/** Windows opens it at sign-in with this word, so that it comes without a window; a Mac says by itself how it was opened. */
const LOGIN = windows ? { args: ['--quiet'] } : {}

/**
 * On a Mac the page fills the whole window, up under the red, yellow and green buttons, so that there is no bar in
 * another colour. How high their row is the page knows from `titlebar-area-height` (src/index.css), which also moves
 * the window there. Elsewhere the title bar stays: on Windows the menu hangs on it.
 */
const FRAME = mac ? ({ titleBarStyle: 'hidden', titleBarOverlay: true } as const) : {}
/** The same for the two pages that stand here. */
const MOVES = 'body::before{content:"";position:fixed;inset:0 0 auto;height:env(titlebar-area-height,0px);-webkit-app-region:drag}'

type Kept = AppSettings & { window?: { x?: number; y?: number; width: number; height: number } }

export function start(shell: Shell) {
  // the installer for Windows asks a running app to end before it replaces it (desktop/windows/installer.nsi).
  // When none runs, this one was started for nothing
  if (process.argv.includes('--quit')) {
    shell.ok()
    return app.exit(0)
  }
  // what Windows calls the app: for its notifications, and under this name it keeps "open at sign-in"
  if (windows) app.setAppUserModelId('me.thomasrosen.contacts')
  const file = join(shell.home, 'app.json'), config = process.env.CONTACTS_ARCHIVE ?? join(shell.home, 'archiv.yaml')
  let kept: Kept = { server: true, atLogin: false }
  try {
    kept = { ...kept, ...(JSON.parse(readFileSync(file, 'utf8')) as Partial<Kept>) }
  } catch {
    // the first time
  }
  const keep = (more: Partial<Kept>) => {
    kept = { ...kept, ...more }
    writeFileSync(`${file}.new`, JSON.stringify(kept, null, 2))
    renameSync(`${file}.new`, file)
  }
  if (mac || windows) kept.atLogin = app.getLoginItemSettings(LOGIN).openAtLogin

  let win: BrowserWindow | undefined, open: DesktopState['open'] = false, ending = false
  const helper = join(process.resourcesPath, 'helper')
  const log = mac ? join(homedir(), 'Library/Logs/Contacts Archiv.log') : join(shell.home, 'archiv.log')
  /** Into the same file as what the server says: why something ended is looked up there. */
  const note = (text: string) => {
    try {
      appendFileSync(log, `${new Date().toISOString()} ${text}\n`)
    } catch {
      // nowhere to write it
    }
  }
  const server = new LocalServer({
    lang: locale,
    file: join(shell.dir, 'server.mjs'),
    helper: mac && existsSync(helper) ? helper : undefined,
    config,
    log,
    changed: () => changed(),
  })
  const updates = new Updates(shell, SITE, ((url: string, o: RequestInit) => session.defaultSession.fetch(url, o)) as typeof fetch, () => changed())
  let sparkle: ReturnType<typeof startSparkle>

  // ---------------------------------------------------------------- how it stands

  function state(): DesktopState {
    const { status: _, ...report } = server.report ?? { status: undefined }
    const { window: __, ...settings } = kept
    return { settings, report: server.report && (report as DesktopState['report']), version: shell.about.version, commit: shell.about.commit, shell: shell.shell, update: updates.state, takesApp: !!sparkle, platform: process.platform, open }
  }
  let soon: ReturnType<typeof setTimeout> | undefined
  function changed() {
    soon ??= setTimeout(() => {
      soon = undefined
      if (ending) return
      win?.webContents.send(STATE, state())
      menus()
    }, 100)
  }

  // ---------------------------------------------------------------- menus

  const act = {
    async 'take-update'() {
      if (await updates.take()) shell.restart()
    },
    'search-update': () => updates.look(),
    'take-app': async () => sparkle?.check(),
    async 'show-folder'() {
      if (server.report?.folder) await os.openPath(server.report.folder)
    },
    async opened() {
      open = false
    },
    scan: () => server.tell('scan'),
    restart: () => server.tell('restart'),
    pause: () => server.tell('pause'),
    resume: () => server.tell('resume'),
    trust: () => server.tell('trust'),
    // one that is only here can't be fetched again from anywhere
    'new-database': async () => server.report?.database === 'cloud' && server.tell('new-database'),
  } satisfies Record<Doing, () => Promise<unknown>>
  const settings = () => ask(true)
  /** Opens the servers in the window, or the notifications, where the updates are. */
  function ask(what: DesktopState['open']) {
    open = what
    show()
    changed()
  }
  // the page looks for both as soon as it is shown: itself and what runs here; each is taken there
  const updateItem = (): MenuItemConstructorOptions => ({ label: tr(updates.state.phase === 'ready' || updates.state.newApp ? 'desktop.update-there' : 'desktop.update-search'), click: () => ask('updates') })
  app.setAboutPanelOptions({ applicationName: 'Contacts', applicationVersion: shell.about.version, version: shell.about.commit, copyright: `${tr('desktop.about-app', { n: shell.shell })}\nElectron ${process.versions.electron}, Node ${process.versions.node}` })
  const separator: MenuItemConstructorOptions = { type: 'separator' }

  let tray: Tray | undefined, before = ''
  function menus() {
    const r = kept.server ? server.report : undefined
    // a menu that is open closes when it is set again: only when something in it is different
    const now = JSON.stringify([r?.state, r?.lines, r?.folder, r?.database, updates.state.phase, updates.state.version, updates.state.newApp, kept.server])
    if (now === before) return
    before = now
    const running = r?.state === 'running' || r?.state === 'starting'
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        ...(kept.server ? (r?.lines ?? [{ text: tr('archive.state-starting') }]) : [{ text: tr('desktop.cloud-only') }]).map((l) => ({ label: 'bad' in l && l.bad ? `⚠ ${l.text}` : l.text, enabled: false })),
        separator,
        { label: tr('archive.app-open'), click: () => show() },
        { label: tr('archive.settings'), click: settings },
        ...(r?.folder ? [separator, { label: tr('archive.folder-show'), click: () => void act['show-folder']() }] : []),
        ...(running ? [{ label: tr('archive.scan'), click: () => void act.scan() }, { label: tr('archive.pause'), click: () => void act.pause() }] : r?.state === 'paused' ? [{ label: tr('archive.resume'), click: () => void act.resume() }] : []),
        separator,
        updateItem(),
        { label: tr('desktop.quit'), click: () => app.quit() },
      ]),
    )
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: app.name,
          submenu: [
            { label: tr('desktop.about'), click: () => app.showAboutPanel() },
            updateItem(),
            separator,
            { label: tr('archive.settings'), accelerator: 'CmdOrCtrl+,', click: settings },
            ...(mac ? ([separator, { role: 'hide', label: tr('desktop.hide') }, { role: 'hideOthers', label: tr('desktop.hide-others') }, { role: 'unhide', label: tr('desktop.show-all') }] satisfies MenuItemConstructorOptions[]) : []),
            separator,
            { label: tr('desktop.quit'), accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
          ],
        },
        {
          label: tr('desktop.edit'),
          submenu: [{ role: 'undo', label: tr('desktop.undo') }, { role: 'redo', label: tr('desktop.redo') }, separator, { role: 'cut', label: tr('desktop.cut') }, { role: 'copy', label: tr('desktop.copy') }, { role: 'paste', label: tr('desktop.paste') }, { role: 'selectAll', label: tr('desktop.select-all') }],
        },
        {
          label: tr('desktop.view'),
          submenu: [{ role: 'reload', label: tr('desktop.reload') }, separator, { role: 'resetZoom', label: tr('desktop.zoom-reset') }, { role: 'zoomIn', label: tr('desktop.zoom-in') }, { role: 'zoomOut', label: tr('desktop.zoom-out') }, separator, { role: 'togglefullscreen', label: tr('desktop.full-screen') }, { role: 'toggleDevTools', label: tr('desktop.developer') }],
        },
        {
          role: 'window',
          label: tr('desktop.window'),
          submenu: [{ label: tr('archive.app-open'), accelerator: 'CmdOrCtrl+0', click: () => show() }, { role: 'minimize', label: tr(mac ? 'desktop.minimize' : 'desktop.minimize-windows') }, { role: 'close', label: tr('desktop.close') }],
        },
      ]),
    )
  }

  // ---------------------------------------------------------------- the window

  const isSite = (url: string) => URL.canParse(url) && new URL(url).origin === SITE
  const outside = (url: string) => /^(https?|mailto|tel|facetime|sms):/.test(url) && void os.openExternal(url)
  /** The first time without the internet: nothing is here yet. */
  const nothing = () =>
    `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta name="color-scheme" content="light dark"><title>Contacts</title><style>${MOVES}body{font:15px system-ui;height:100vh;margin:0;display:grid;place-content:center;justify-items:center;gap:12px}</style><p>${tr('desktop.no-page')}</p><a href="${SITE}/">${tr('desktop.again')}</a><script>addEventListener('online',()=>location.href=${JSON.stringify(`${SITE}/`)})</script>`)}`
  /** The page ended again and again: it is not started by itself any more. */
  const ended = () =>
    `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta name="color-scheme" content="light dark"><title>Contacts</title><style>${MOVES}body{font:15px system-ui;height:100vh;margin:0;display:grid;place-content:center;justify-items:center;gap:12px;text-align:center}p{margin:0;max-width:26em}small{opacity:.6}</style><p>${tr('desktop.ended')}</p><small>${log.replace(homedir(), '~')}</small><a href="${SITE}/">${tr('desktop.again')}</a>`)}`
  /** when the page of the window ended by itself, the last times */
  let endings: number[] = []
  function show() {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      return void win.focus()
    }
    void app.dock?.show()
    const w = (win = new BrowserWindow({ ...FRAME, width: 1280, height: 860, ...kept.window, minWidth: 380, minHeight: 480, title: 'Contacts', show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#ffffff', webPreferences: { preload: join(shell.dir, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true } }))
    w.once('ready-to-show', () => w.show())
    w.on('close', () => keep({ window: w.getNormalBounds() }))
    w.on('closed', () => {
      win = undefined
      app.dock?.hide()
      changed()
    })
    const c = w.webContents
    // while the window gets larger or smaller the page can be a moment behind: what is seen there has its colour (`theme-color`, App.tsx)
    c.on('did-change-theme-color', (_, color) => color && w.setBackgroundColor(color))
    // the page only hears of it from here (src/components/mapGestures.ts)
    w.on('rotate-gesture', (_, degrees) => isSite(c.getURL()) && c.send(ROTATE, degrees))
    c.on('did-fail-load', (_, code, __, url, isMain) => isMain && code !== -3 && isSite(url) && void c.loadURL(nothing()))
    c.on('will-navigate', (e, url) => {
      if (isSite(url)) return
      e.preventDefault()
      outside(url)
    })
    c.setWindowOpenHandler(({ url }) => {
      if (isSite(url) || url.startsWith('blob:')) return { action: 'allow' }
      outside(url)
      return { action: 'deny' }
    })
    c.on('render-process-gone', (_, about) => {
      if (about.reason === 'clean-exit') return
      note(`the window ended: ${about.reason} (${about.exitCode})`)
      if (w.isDestroyed()) return
      const now = Date.now()
      endings = [...endings.filter((t) => now - t < 5 * 60_000), now]
      // what it does by itself ends it: after the second time the page leaves that file alone (src/model/crashGuard.ts). If it still goes on, starting it again only does the same
      void (endings.length > 4 ? c.loadURL(ended()) : c.reload())
    })
    c.on('context-menu', (_, p) => {
      const items: MenuItemConstructorOptions[] = [
        ...p.dictionarySuggestions.map((word) => ({ label: word, click: () => c.replaceMisspelling(word) })),
        ...(p.dictionarySuggestions.length ? [separator] : []),
        ...(p.linkURL ? [{ label: tr('desktop.copy-link'), click: () => clipboard.writeText(p.linkURL) }] : []),
        ...(p.isEditable ? [{ role: 'cut' as const, label: tr('desktop.cut'), enabled: p.editFlags.canCut }] : []),
        ...(p.isEditable || p.selectionText ? [{ role: 'copy' as const, label: tr('desktop.copy'), enabled: p.editFlags.canCopy }] : []),
        ...(p.isEditable ? [{ role: 'paste' as const, label: tr('desktop.paste'), enabled: p.editFlags.canPaste }] : []),
      ]
      if (items.length) Menu.buildFromTemplate(items).popup({ window: w })
    })
    void c.loadURL(`${SITE}/`)
  }

  // ---------------------------------------------------------------- what the page may do

  const allowed = new Set(['clipboard-read', 'clipboard-sanitized-write', 'geolocation', 'media', 'notifications', 'fullscreen', 'persistent-storage', 'storage-access', 'local-network-access', 'local-network', 'loopback-network', 'fileSystem', 'screen-wake-lock'])
  const s = session.defaultSession
  s.setPermissionRequestHandler((c, what, done) => done(isSite(c.getURL()) && allowed.has(what)))
  s.setPermissionCheckHandler((_, what, origin) => isSite(origin) && allowed.has(what))
  // the server on this computer has a certificate of its own making: exactly that one is right here
  s.setCertificateVerifyProc((r, done) => {
    if (r.hostname !== 'localhost') return done(-3)
    try {
      const sum = (pem: string | Buffer) => createHash('sha256').update(new X509Certificate(pem).raw).digest('hex')
      done(sum(r.certificate.data) === sum(readFileSync(certificateFile(config))) ? 0 : -3)
    } catch {
      done(-3)
    }
  })

  const can = {
    state,
    ticket: () => server.ticket,
    do: (what: Doing) => (Object.hasOwn(act, what) ? act[what]().then(() => {}) : undefined),
    async chooseFolder(now?: string) {
      const got = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], ...(now ? { defaultPath: now } : {}) })
      return got.filePaths[0]
    },
    asksToSort: (folder: string) => asksToSort(folder),
    // the cloud is the one the window shows, unless the page names another
    async setServer(change: Change) {
      if (!kept.server) keep({ server: true })
      server.start()
      const why = await server.tell('set', { ...change, cloud: change.cloud || state().report?.cloud || SITE })
      changed()
      return why
    },
    async setApp({ server: on, atLogin }: Partial<AppSettings>) {
      if (atLogin !== undefined) app.setLoginItemSettings({ openAtLogin: atLogin, ...LOGIN })
      keep({ ...(on !== undefined ? { server: on } : {}), ...(atLogin !== undefined ? { atLogin: mac || windows ? app.getLoginItemSettings(LOGIN).openAtLogin : atLogin } : {}) })
      if (on === true) server.start()
      if (on === false) await server.stop()
      changed()
    },
  }
  ipcMain.handle(CHANNEL, (e, what: string, x: unknown) => {
    if (e.sender !== win?.webContents || e.senderFrame !== e.sender.mainFrame || !isSite(e.senderFrame.url)) throw new Error('not allowed')
    return Object.hasOwn(can, what) ? (can as unknown as Record<string, (x: unknown) => unknown>)[what](x) : undefined
  })

  // ---------------------------------------------------------------- from start to end

  process.on('uncaughtException', (err) => console.error(err))
  // the one that draws, or one that plays a video
  app.on('child-process-gone', (_, about) => about.reason !== 'clean-exit' && note(`${about.name ?? about.type} ended: ${about.reason} (${about.exitCode})`))
  // much more memory than usual is written down before it is too much, with whose it is
  let most = 2_000_000
  const memory = setInterval(() => {
    const all = app.getAppMetrics().map((p) => ({ what: p.name ?? p.type, kb: p.memory.workingSetSize })).sort((a, b) => b.kb - a.kb)
    if (!all[0] || all[0].kb < most * 1.25) return
    most = all[0].kb
    note(`memory: ${all.slice(0, 3).map((p) => `${p.what} ${(p.kb / 1_048_576).toFixed(1)} GB`).join(', ')}`)
  }, 30_000)
  app.on('window-all-closed', () => {})
  app.on('activate', () => show())
  app.on('second-instance', (_, argv) => (argv.includes('--quit') ? app.quit() : show()))
  powerMonitor.on('resume', () => void server.tell('wake'))
  app.on('before-quit', (e) => {
    if (ending) return
    e.preventDefault()
    ending = true
    clearInterval(memory)
    updates.stop()
    shell.ok()
    void server.stop().then(() => app.quit())
  })

  // without a window the Mac would let the app doze, and with it the answer to a disk that goes
  if (mac) systemPreferences.setUserDefault('NSAppSleepDisabled', 'boolean', true)
  // the Mac colours a black symbol itself, light or dark; elsewhere it would not be seen on a dark bar
  const icon = nativeImage.createFromDataURL(mac ? tray1 : trayColor1)
  icon.addRepresentation({ scaleFactor: 2, dataURL: mac ? tray2 : trayColor2 })
  if (mac) icon.setTemplateImage(true)
  tray = new Tray(icon)
  tray.setToolTip('Contacts')
  // on a Mac a click opens the menu; elsewhere that is the right button, and the left one opens the window
  if (!mac) tray.on('click', () => show())
  menus()
  if (kept.server) server.start()
  updates.start()
  const byItself = process.argv.includes('--quiet') || (mac && app.getLoginItemSettings().wasOpenedAtLogin)
  if (!byItself) show()
  else app.dock?.hide()
  sparkle = startSparkle(trying ? `${SITE}/appcast.xml` : '', note)
  changed()

  // it runs as soon as the server has said something. One that never does is given up (desktop/shell.cjs)
  const from = Date.now()
  const watch = setInterval(() => {
    if (!kept.server || server.report) {
      clearInterval(watch)
      shell.ok()
    } else if (Date.now() - from > 90_000 && !shell.inside) {
      clearInterval(watch)
      app.relaunch()
      app.exit(1)
    }
  }, 5000)
}
