import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

/*
 * Everything of the desktop app that it can't replace by itself: Electron with its Node, the first
 * file it runs, the small program for the Mac, its icon and how it is put together. Only when one of
 * them changes, this changes, and only then the app is built again (.github/workflows/deploy.yml).
 *
 * The app for the Mac and the one for Windows each have their own: what only one of them is made of
 * (desktop/mac, desktop/windows) does not make the other one new.
 * `node scripts/appKey.ts [folder] [win32]` prints it.
 */
export function appKey(root = '.', platform = 'darwin') {
  const lock = JSON.parse(readFileSync(`${root}/package-lock.json`, 'utf8')) as { packages: Record<string, { version: string }> }, sum = createHash('sha256')
  const own = platform === 'win32' ? 'desktop/windows' : 'desktop/mac'
  sum.update(lock.packages['node_modules/electron'].version)
  for (const f of ['desktop/shell.cjs', 'desktop/build.mjs', ...(existsSync(`${root}/${own}`) ? readdirSync(`${root}/${own}`).sort() : []).map((n) => `${own}/${n}`), 'public/icons/512.png']) sum.update(`\n${f}\n`).update(readFileSync(`${root}/${f}`))
  // the one for the Mac is the same as before there were two
  if (platform === 'win32') sum.update('\nwin32')
  return sum.digest('hex').slice(0, 16)
}

if (import.meta.main) console.log(appKey(process.argv[2], process.argv[3]))
