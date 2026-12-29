import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appKey } from '../scripts/appKey.ts'

/*
 * Builds the app into dist-app: Electron, desktop/shell.cjs and the version of the moment
 * (scripts/desktop.ts), which later replaces itself. So this is only needed again for a newer Electron,
 * or when something it is made of changes: scripts/appKey.ts knows what.
 *
 * `npm run build:desktop -- [arm64 | x64]`; for the Mac only on a Mac, with the command line tools of Xcode 26 or newer.
 */

const mac = process.platform === 'darwin', arch = process.argv[2] ?? (mac ? 'arm64' : process.arch)
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] })
const work = mkdtempSync(join(tmpdir(), 'app-')), src = join(work, 'src')
run(process.execPath, 'scripts/desktop.ts')
mkdirSync(join(src, 'version'), { recursive: true })
cpSync('desktop/shell.cjs', join(src, 'shell.cjs'))
for (const f of ['app.cjs', 'preload.cjs', 'server.mjs', 'latest.json']) cpSync(join('dist-desktop', f), join(src, 'version', f))
const { version } = JSON.parse(readFileSync('dist-desktop/latest.json', 'utf8'))
// `key`: which app this is (src/desktop/updates.ts)
writeFileSync(join(src, 'package.json'), JSON.stringify({ name: 'contacts', productName: 'Contacts', version, main: 'shell.cjs', key: appKey() }))

const extraResource = []
let icon
if (mac) {
  const helper = join(work, 'helper'), set = join(work, 'icon.iconset')
  run('swiftc', '-O', '-swift-version', '5', '-target', `${arch === 'x64' ? 'x86_64' : 'arm64'}-apple-macos14.0`, 'desktop/mac/main.swift', 'desktop/mac/Pictures.swift', 'desktop/mac/Model.swift',
    // only there from macOS 26 on: without it the rest still runs
    '-Xlinker', '-weak_framework', '-Xlinker', 'FoundationModels', '-o', helper)
  extraResource.push(helper)
  mkdirSync(set)
  for (const px of [16, 32, 128, 256, 512]) {
    run('sips', '-z', px, px, 'public/icons/512.png', '--out', join(set, `icon_${px}x${px}.png`))
    if (px < 512) run('sips', '-z', px * 2, px * 2, 'public/icons/512.png', '--out', join(set, `icon_${px}x${px}@2x.png`))
  }
  icon = join(work, 'icon.icns')
  run('iconutil', '-c', 'icns', set, '-o', icon)
}
rmSync('dist-app', { recursive: true, force: true })
const [out] = await packager({
  dir: src,
  out: join(work, 'out'),
  arch,
  platform: process.platform,
  electronVersion: JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version,
  // files that are run and read by path
  asar: false,
  prune: false,
  icon,
  extraResource,
  appBundleId: 'me.thomasrosen.contacts.archiv',
  appCategoryType: 'public.app-category.productivity',
  // German menus of the system itself, and no symbol in the Dock before there is a window
  extendInfo: { LSUIElement: true, LSMinimumSystemVersion: '14.0', CFBundleDevelopmentRegion: 'de', CFBundleLocalizations: ['de', 'en'], NSLocalNetworkUsageDescription: 'Contacts fragt Server in deinem Netzwerk nach Fotos.', NSLocationWhenInUseUsageDescription: 'Zeigt auf der Karte, wo du bist.' },
  quiet: true,
})
cpSync(out, 'dist-app', { recursive: true, verbatimSymlinks: true })
if (mac) {
  const app = 'dist-app/Contacts.app'
  // without an account at Apple: signed, but by nobody it knows
  run('codesign', '--force', '--deep', '--sign', '-', app)
  run('codesign', '--verify', '--deep', '--strict', app)
  run('ditto', '-c', '-k', '--keepParent', app, 'dist-app/Contacts.zip')
}
rmSync(work, { recursive: true, force: true })
