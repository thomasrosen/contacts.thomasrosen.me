import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/*
 * The app for the Mac: what desktop/build.mjs builds, with Sparkle in it, which replaces the app itself
 * with a newer one (sparkle.m, scripts/appcast.ts). `npm run build:desktop -- [arm64 | x64]`.
 *
 * build.mjs itself knows nothing of Sparkle, so that the app for Windows is not built again because of it
 * (scripts/appKey.ts). On Linux this is the same as build.mjs, to try the app out there.
 */

/** From https://github.com/sparkle-project/Sparkle: the version, and what its own Package.swift says the file has to be. */
const SPARKLE = { version: '2.11.2', sha256: '0510ce38ba0f7404ea1898c90eb6126990f995fca74e6d0e6145651e5896fa68' }
/** A new app is only taken when it is signed with the other half of this key, the secret SPARKLE_KEY at GitHub (docs/dev/desktop.md). */
const KEY = readFileSync('desktop/mac/sparkle.pub', 'utf8').trim()
const FEED = 'https://github.com/thomasrosen/contacts.thomasrosen.me/releases/download/mac-app/appcast.xml'

const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] })
execFileSync(process.execPath, ['desktop/build.mjs', ...process.argv.slice(2)], { stdio: 'inherit' })
if (process.platform === 'darwin') {
  const arch = process.argv[2] === 'x64' ? 'x86_64' : 'arm64', app = 'dist-app/Contacts.app', frameworks = `${app}/Contents/Frameworks`, work = mkdtempSync(join(tmpdir(), 'sparkle-'))
  const res = await fetch(`https://github.com/sparkle-project/Sparkle/releases/download/${SPARKLE.version}/Sparkle-for-Swift-Package-Manager.zip`), zip = Buffer.from(await res.arrayBuffer())
  if (!res.ok || createHash('sha256').update(zip).digest('hex') !== SPARKLE.sha256) throw new Error(`Sparkle ${SPARKLE.version}: ${res.status}, or not the file it should be`)
  writeFileSync(join(work, 'sparkle.zip'), zip)
  run('ditto', '-x', '-k', join(work, 'sparkle.zip'), work)
  const from = join(work, 'Sparkle.xcframework/macos-arm64_x86_64'), framework = `${frameworks}/Sparkle.framework`
  run('ditto', join(from, 'Sparkle.framework'), framework)
  // only for apps in Apple's sandbox
  for (const f of ['XPCServices', 'Versions/B/XPCServices']) rmSync(join(framework, f), { recursive: true, force: true })

  const headers = resolve(process.execPath, '../../include/node')
  if (!existsSync(headers)) throw new Error(`No headers of Node in ${headers}`)
  run('clang', '-fobjc-arc', '-O2', '-Wall', '-bundle', '-undefined', 'dynamic_lookup', '-target', `${arch}-apple-macos14.0`, '-I', headers, '-F', from, '-framework', 'Sparkle', '-framework', 'Cocoa', '-Wl,-rpath,@loader_path/../Frameworks', 'desktop/mac/sparkle.m', '-o', `${app}/Contents/Resources/sparkle.node`)

  // it looks by itself, but nothing is installed before somebody says so
  const plist = { SUFeedURL: FEED, SUPublicEDKey: KEY, SUEnableAutomaticChecks: true, SUAllowsAutomaticUpdates: false, SUVerifyUpdateBeforeExtraction: true }
  for (const [name, x] of Object.entries(plist)) run('plutil', '-replace', name, typeof x === 'string' ? '-string' : '-bool', String(x), `${app}/Contents/Info.plist`)
  run('codesign', '--force', '--deep', '--sign', '-', app)
  run('codesign', '--verify', '--deep', '--strict', app)
  rmSync('dist-app/Contacts.zip')
  run('ditto', '-c', '-k', '--keepParent', app, 'dist-app/Contacts.zip')
  rmSync(work, { recursive: true, force: true })
}
