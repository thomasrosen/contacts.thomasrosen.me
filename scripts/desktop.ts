import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { VERSION } from '../src/version.ts'
import { appKey } from './appKey.ts'

/*
 * What the app for the computer loads by itself: its server, its menus, the way to the page. Made with
 * every build of the website into dist/client/desktop, so both always come out together
 * (`latest.json`, src/desktop/updates.ts). `dist-desktop` has the same, to be put into the app (desktop/build.mjs).
 */

/** The oldest app that can run it: SHELL of desktop/shell.cjs. Counted up together with it. */
const SHELL = 1

// through Node itself: Windows can't run the file in .bin
const vite = (...args: string[]) => execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', ...args], { stdio: ['ignore', 'ignore', 'inherit'] })
rmSync('dist-desktop', { recursive: true, force: true })
vite('--config', 'vite.archive.ts')
vite('--config', 'vite.desktop.ts', '--mode', 'app')
vite('--config', 'vite.desktop.ts', '--mode', 'preload')
cpSync('dist-archive/contacts-archiv.mjs', 'dist-desktop/server.mjs')

const git = (...args: string[]) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}
const files: Record<string, { url: string; sha256: string; size: number }> = {}
const web = existsSync('dist/client') ? 'dist/client/desktop' : ''
if (web) {
  rmSync(web, { recursive: true, force: true })
  mkdirSync(web, { recursive: true })
}
for (const name of ['app.cjs', 'preload.cjs', 'server.mjs']) {
  const data = readFileSync(`dist-desktop/${name}`), sha256 = createHash('sha256').update(data).digest('hex')
  const at = name.replace('.', `-${sha256.slice(0, 12)}.`)
  files[name] = { url: `/desktop/${at}`, sha256, size: data.length }
  if (web) writeFileSync(`${web}/${at}`, data)
}
const latest = JSON.stringify({ version: VERSION, commit: git('rev-parse', '--short', 'HEAD'), built: Number(process.env.BUILT) || Math.floor(Date.now() / 1000), shell: SHELL, app: appKey(), apps: { win32: appKey('.', 'win32') }, files }, null, 1)
writeFileSync('dist-desktop/latest.json', latest)
if (web) writeFileSync(`${web}/latest.json`, latest)
