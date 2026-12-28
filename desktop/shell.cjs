/*
 * The only code that is built into the app. Everything else (window, menus, server) is a "version": three
 * files that lie beside each other, `app.cjs`, `preload.cjs` and `server.mjs`, with a list of their
 * checksums (`latest.json`). One came with the app, newer ones are loaded from the website
 * (src/desktop/updates.ts), so the app itself is hardly ever built again.
 *
 * This starts the newest one that is whole. One that did not get going twice is not tried again, and the one
 * before it runs.
 */
const { app, dialog } = require('electron')
const { createHash } = require('node:crypto')
const { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

/** Counted up when versions need something of this file or of Electron that older apps don't have (scripts/desktop.ts). */
const SHELL = 1

// where the settings of the server are, too (src/archive/config.ts); the name is from when the app was only that
const home = process.env.CONTACTS_HOME || join(app.getPath('appData'), 'Contacts Archiv')
const versions = join(home, 'Versionen'), stateFile = join(versions, 'state.json')
mkdirSync(versions, { recursive: true })
app.setPath('userData', join(home, 'Fenster'))

/** What is known of the ones that were started: { trying: { id, n }, bad: [id] } */
function state() {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8'))
  } catch {
    return {}
  }
}
function setState(next) {
  writeFileSync(`${stateFile}.new`, JSON.stringify(next))
  renameSync(`${stateFile}.new`, stateFile)
}

/** The version in this folder, if all of it is there and as it was made. */
function read(dir) {
  try {
    const about = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'))
    for (const name of ['app.cjs', 'preload.cjs', 'server.mjs']) if (createHash('sha256').update(readFileSync(join(dir, name))).digest('hex') !== about.files[name].sha256) return undefined
    return about.shell <= SHELL ? { dir, about, id: `${about.built}` } : undefined
  } catch {
    return undefined
  }
}
function newest() {
  const { bad = [] } = state(), inside = read(join(__dirname, 'version'))
  const loaded = existsSync(versions) ? readdirSync(versions, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.endsWith('.half')).map((d) => read(join(versions, d.name))) : []
  return [inside, ...loaded].filter((v) => v && (v === inside || !bad.includes(v.id))).sort((a, b) => b.about.built - a.about.built)[0]
}

function start() {
  const s = state(), v = newest()
  if (!v) return dialog.showErrorBox('Contacts', 'Please download the app again.'), app.exit(1)
  const n = s.trying?.id === v.id ? s.trying.n + 1 : 1
  if (n > 2 && v.dir !== join(__dirname, 'version')) {
    setState({ bad: [...(s.bad ?? []), v.id].slice(-20) })
    return start()
  }
  setState({ ...s, trying: { id: v.id, n } })
  try {
    require(join(v.dir, 'app.cjs')).start({
      dir: v.dir,
      about: v.about,
      shell: SHELL,
      /** the one that came with the app: there is none to go back to */
      inside: v.dir === join(__dirname, 'version'),
      home,
      versions,
      /** it runs: the next start begins to count anew */
      ok: () => setState({ ...state(), trying: undefined }),
      isBad: (id) => (state().bad ?? []).includes(String(id)),
      restart: (quiet) => (app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== '--quiet'), ...(quiet ? ['--quiet'] : [])] }), app.quit()),
    })
  } catch (err) {
    console.error('version', v.id, err)
    app.relaunch()
    app.exit(1)
  }
}

// a second one would only start the same server again: the first one shows its window
if (!app.requestSingleInstanceLock()) app.exit(0)
else app.whenReady().then(start)
