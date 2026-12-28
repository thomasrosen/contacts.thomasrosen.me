import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'

/*
 * Everything of the desktop app that it can't replace by itself: Electron with its Node, the first
 * file it runs, the small program for the Mac, its icon and how it is put together. Only when one of
 * them changes, this changes, and only then the app is built again (.github/workflows/deploy.yml).
 * `node scripts/appKey.ts` prints it.
 */
export function appKey(root = '.') {
  const lock = JSON.parse(readFileSync(`${root}/package-lock.json`, 'utf8')) as { packages: Record<string, { version: string }> }, sum = createHash('sha256')
  sum.update(lock.packages['node_modules/electron'].version)
  for (const f of ['desktop/shell.cjs', 'desktop/build.mjs', ...readdirSync(`${root}/desktop/mac`).sort().map((n) => `desktop/mac/${n}`), 'public/icons/512.png']) sum.update(`\n${f}\n`).update(readFileSync(`${root}/${f}`))
  return sum.digest('hex').slice(0, 16)
}

if (import.meta.main) console.log(appKey(process.argv[2]))
