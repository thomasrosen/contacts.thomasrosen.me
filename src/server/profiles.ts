import { CAL_PRINCIPAL } from './caldav'
import { xmlEsc } from './carddav'

/*
 * Configuration profiles that add the contacts or the calendar to an iPhone or a Mac, with
 * everything filled in but the password (the device asks for it):
 *
 *   /api/profil/kontakte.mobileconfig?user=<e-mail address>
 *   /api/profil/kalender.mobileconfig?user=<e-mail address>
 *
 * They hold nothing secret, so they need no sign-in. Served instead of made in the browser, because
 * the iPhone only takes a profile from a link opened in Safari. Installing one with the same
 * identifier again replaces it.
 */
export const PROFILES = '/api/profil/'

const KINDS = {
  kontakte: { id: 'me.thomasrosen.contacts', name: 'Kontakte', type: 'carddav', key: 'CardDAV', principal: '/dav/principal/' },
  kalender: { id: 'me.thomasrosen.contacts.termine', name: 'Termine', type: 'caldav', key: 'CalDAV', principal: CAL_PRINCIPAL },
} as const

export function appleProfile(url: URL) {
  const which = url.pathname.slice(PROFILES.length).replace(/\.mobileconfig$/, '')
  if (!Object.hasOwn(KINDS, which)) return new Response('Not found', { status: 404 })
  const { id, name, type, key, principal } = KINDS[which as keyof typeof KINDS]
  const user = (url.searchParams.get('user') ?? '').slice(0, 200)
  // without it only on the computer the server runs on (src/archive/web.ts)
  const secure = url.protocol === 'https:', title = `${name} (${url.hostname})`
  const s = (k: string, v: string) => `<key>${k}</key><string>${xmlEsc(v)}</string>`
  const uuid = () => crypto.randomUUID().toUpperCase()
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
${s(`${key}AccountDescription`, title)}
${s(`${key}HostName`, url.hostname)}
<key>${key}Port</key><integer>${url.port || (secure ? 443 : 80)}</integer>
${s(`${key}PrincipalURL`, url.origin + principal)}
<key>${key}UseSSL</key><${secure}/>
${user ? s(`${key}Username`, user) : ''}
${s('PayloadDisplayName', name)}
${s('PayloadIdentifier', `${id}.${type}`)}
${s('PayloadType', `com.apple.${type}.account`)}
${s('PayloadUUID', uuid())}
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
${s('PayloadDisplayName', title)}
${s('PayloadIdentifier', id)}
${s('PayloadType', 'Configuration')}
${s('PayloadUUID', uuid())}
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`
  return new Response(xml, {
    headers: { 'content-type': 'application/x-apple-aspen-config', 'content-disposition': `attachment; filename="${which}.mobileconfig"`, 'cache-control': 'no-store' },
  })
}
