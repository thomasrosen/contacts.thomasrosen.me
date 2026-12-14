import { Download } from 'lucide-react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { getThing, propsOf, propValue } from '@/model/ops'
import { download } from '@/model/vcard'

/**
 * How to add the address book to the Contacts app on the iPhone (CardDAV, see worker/carddav.ts):
 * the e-mail address of the signed-in person + the CardDAV password, or a configuration profile
 * that fills in everything but the password.
 */
export function IphoneSyncDialog({ open, onOpenChange, doc, user }: { open: boolean; onOpenChange: (o: boolean) => void; doc: Y.Doc; user: string }) {
  const host = window.location.hostname
  const email = propsOf(getThing(doc, user), 'email')
    .map(([, p]) => propValue(p).trim())
    .find(Boolean)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kontakte aufs iPhone</DialogTitle>
          <DialogDescription>
            Alle Personen und Organisationen erscheinen in der Kontakte-App und lassen sich dort auch bearbeiten. Änderungen vom iPhone kommen sofort hier an, in die andere
            Richtung nach ein paar Minuten. Löschen am iPhone wird ignoriert.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Einstellungen → Apps → Kontakte → Kontaktaccounts → Account hinzufügen → Andere → CardDAV-Account hinzufügen</li>
            <li>
              Server: <code className="rounded bg-muted px-1">{host}</code>
            </li>
            <li>
              Benutzername: {email ? <code className="rounded bg-muted px-1">{email}</code> : <span className="text-destructive">erst eine E-Mail-Adresse bei dir eintragen</span>}
            </li>
            <li>Passwort: das CardDAV-Passwort</li>
          </ol>
          <p className="text-muted-foreground">
            Damit neue Kontakte vom iPhone hier landen: Einstellungen → Apps → Kontakte → Standardaccount auf dieses Konto stellen.
          </p>
          <Button variant="secondary" disabled={!email} onClick={() => download('kontakte.mobileconfig', mobileconfig(host, email ?? ''), 'application/x-apple-aspen-config')}>
            <Download /> Profil fürs iPhone laden
          </Button>
          <p className="text-xs text-muted-foreground">Das Profil auf dem iPhone öffnen, dann unter Einstellungen → Profil geladen installieren; das Passwort wird dabei abgefragt.</p>
        </div>
      </DialogContent>
    </Dialog>
  )
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function mobileconfig(host: string, email: string) {
  const id = 'me.thomasrosen.contacts'
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>CardDAVAccountDescription</key><string>Kontakte (${xml(host)})</string>
      <key>CardDAVHostName</key><string>${xml(host)}</string>
      <key>CardDAVPort</key><integer>443</integer>
      <key>CardDAVPrincipalURL</key><string>https://${xml(host)}/dav/principal/</string>
      <key>CardDAVUseSSL</key><true/>
      <key>CardDAVUsername</key><string>${xml(email)}</string>
      <key>PayloadDisplayName</key><string>Kontakte</string>
      <key>PayloadIdentifier</key><string>${id}.carddav</string>
      <key>PayloadType</key><string>com.apple.carddav.account</string>
      <key>PayloadUUID</key><string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadVersion</key><integer>1</integer>
    </dict>
  </array>
  <key>PayloadDisplayName</key><string>Kontakte (${xml(host)})</string>
  <key>PayloadIdentifier</key><string>${id}</string>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>${crypto.randomUUID().toUpperCase()}</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict>
</plist>
`
}
