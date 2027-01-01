import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Release } from '../src/model/changelog.ts'

/*
 * The list Sparkle reads to find a newer app for the Mac (desktop/mac/build.mjs): only the newest one is in
 * it, signed, with what is new in every language. Written by deploy.yml whenever the app was built:
 * `SPARKLE_KEY=… node scripts/appcast.ts <zip> <address of the zip> > appcast.xml`
 *
 * Without anything behind it, it prints the public half of the key.
 *
 * SPARKLE_KEY is 32 random bytes in base64, as Sparkle's own generate_keys exports it.
 */

/** What stands before those 32 bytes in the form Node reads (PKCS 8, Ed25519). */
const BEFORE = Buffer.from('302e020100300506032b657004220420', 'hex')
export const privateKey = (seed: string) => {
  const bytes = Buffer.from(seed.trim(), 'base64')
  if (bytes.length !== 32) throw new Error('SPARKLE_KEY: not 32 bytes in base64')
  return createPrivateKey({ key: Buffer.concat([BEFORE, bytes]), format: 'der', type: 'pkcs8' })
}
/** The other half, as it stands in the app (SUPublicEDKey, desktop/mac/sparkle.pub). */
export const publicKey = (seed: string) => createPublicKey(privateKey(seed)).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')

const safe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function appcast({ zip, url, seed, release, at = new Date() }: { zip: Buffer; url: string; seed: string; release: Pick<Release, 'version' | 'summary' | 'changes'>; at?: Date }) {
  const { version, summary, changes } = release
  const news = Object.keys(summary).map((l) => `      <description xml:lang="${l.slice(0, 2)}" sparkle:format="html">${safe(`<p>${safe(summary[l])}</p><ul>${changes.map((c) => `<li>${safe(c.text[l])}</li>`).join('')}</ul>`)}</description>`)
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Contacts</title>
    <item>
      <title>${version}</title>
      <pubDate>${at.toUTCString()}</pubDate>
      <sparkle:version>${version}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>14.0</sparkle:minimumSystemVersion>
${news.join('\n')}
      <enclosure url="${safe(url)}" length="${zip.length}" type="application/octet-stream" sparkle:edSignature="${sign(null, zip, privateKey(seed)).toString('base64')}" />
    </item>
  </channel>
</rss>
`
}

if (import.meta.main) {
  const [zip, url] = process.argv.slice(2), seed = process.env.SPARKLE_KEY ?? ''
  if (!zip) console.log(publicKey(seed)), process.exit()
  // an app that is signed with another key is never taken by those that are out there
  if (publicKey(seed) !== readFileSync('desktop/mac/sparkle.pub', 'utf8').trim()) throw new Error('SPARKLE_KEY does not belong to desktop/mac/sparkle.pub')
  const { readChangelog } = await import('./changelog.ts')
  process.stdout.write(appcast({ zip: readFileSync(zip), url, seed, release: readChangelog()[0] }))
}
