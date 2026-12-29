import { resedit } from '@electron/packager/resedit'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { appKey } from '../../scripts/appKey.ts'

/*
 * The app for Windows: what desktop/build.mjs builds, with its icon, and an installer around it
 * (installer.nsi) in dist-installer/Contacts.exe. `npm run build:windows`, only on Windows, with NSIS
 * (https://nsis.sourceforge.io, on GitHub's computers it is there).
 *
 * build.mjs itself knows nothing of Windows, so that the app for the Mac is not built again because of
 * it (scripts/appKey.ts). When it has to change anyway, the icon and the key can move there.
 */

if (process.platform !== 'win32') throw new Error('The app for Windows is built on Windows.')
execFileSync(process.execPath, ['desktop/build.mjs', 'x64'], { stdio: 'inherit' })
await resedit('dist-app/Contacts.exe', { iconPath: 'desktop/windows/icon.ico' })
// which app this is (src/desktop/updates.ts): the one for Windows has a key of its own
const about = 'dist-app/resources/app/package.json', pkg = JSON.parse(readFileSync(about, 'utf8'))
writeFileSync(about, JSON.stringify({ ...pkg, key: appKey('.', 'win32') }))
// not into dist-app: there the app itself has this name
mkdirSync('dist-installer', { recursive: true })
const makensis = [join(process.env['ProgramFiles(x86)'] ?? '', 'NSIS', 'makensis.exe'), join(process.env.ProgramFiles ?? '', 'NSIS', 'makensis.exe')].find((f) => existsSync(f)) ?? 'makensis'
execFileSync(makensis, ['/V2', `/DVERSION=${pkg.version}`, `/DFROM=${resolve('dist-app')}`, `/DOUT=${resolve('dist-installer/Contacts.exe')}`, 'installer.nsi'], { cwd: 'desktop/windows', stdio: 'inherit' })
