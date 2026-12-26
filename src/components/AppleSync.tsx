import { Check, ChevronRight, Copy, Download } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { getThing, propsOf, propValue } from '@/model/ops'
import { cn } from '@/lib/utils'

export type AppleSync = 'contacts' | 'calendar'

const TEXTS: Record<AppleSync, { title: string; about: string; profile: string; app: string; account: string; good: ReactNode[] }> = {
  contacts: {
    title: 'Kontakte in Apples Kontakte-App',
    about: 'Alle Personen und Organisationen erscheinen in der Kontakte-App auf deinem iPhone oder Mac. Du kannst sie dort auch bearbeiten und neue anlegen.',
    profile: 'kontakte',
    app: 'Kontakte',
    account: 'Einstellungen → Apps → Kontakte → Kontaktaccounts → Account hinzufügen → Andere → CardDAV-Account hinzufügen',
    good: [
      'Damit neue Kontakte vom iPhone hier landen: Einstellungen → Apps → Kontakte → Standardaccount auf dieses Konto stellen.',
      'Was du auf dem iPhone änderst, ist gleich hier. In die andere Richtung dauert es ein paar Minuten.',
      'Löschen auf dem iPhone wird ignoriert, der Kontakt kommt zurück.',
    ],
  },
  calendar: {
    title: 'Termine in Apples Kalender-App',
    about: 'Alle Termine erscheinen als Kalender „Termine“ auf deinem iPhone oder Mac. Du kannst sie dort auch verschieben, bearbeiten und neue anlegen.',
    profile: 'kalender',
    app: 'Kalender',
    account: 'Einstellungen → Apps → Kalender → Kalenderaccounts → Account hinzufügen → Andere → CalDAV-Account hinzufügen',
    good: [
      <>
        Wähle beim Anlegen den Kalender „Termine“. Dort werden <b className="font-medium text-foreground">keine Einladungen verschickt</b>, wer eingeladen ist, wird hier nur als dabei notiert. In einem iCloud-Kalender würde Apple
        echte Einladungen verschicken.
      </>,
      'Wer dabei war: unter „Teilnehmer“ den Namen eintippen. Das geht auch bei Personen ohne E-Mail-Adresse.',
      'Fehlen ältere Termine: Einstellungen → Apps → Kalender → Synchr. → Alle Ereignisse.',
      'Termine ohne genauen Tag (nur Jahr oder Monat) stehen nur hier. Ohne Ende sind sie auf dem iPhone eine Stunde lang.',
      'Löschen auf dem iPhone wird ignoriert, der Termin kommt zurück.',
    ],
  },
}

/** An installed web app can't install profiles, only Safari can: this makes the iPhone open the link there. */
const profileLink = (url: string) => ('standalone' in navigator && navigator.standalone ? url.replace(/^https:/, 'x-safari-https:') : url)

/**
 * How to add the contacts or the events to an iPhone or a Mac (worker/carddav.ts, worker/caldav.ts):
 * a configuration profile that fills in everything but the password (worker/profiles.ts), or by hand.
 */
export function AppleSyncDialog({ which, onClose, doc, user }: { which: AppleSync | null; onClose: () => void; doc: Y.Doc; user: string }) {
  // the text stays while the dialog fades out
  const [last, setLast] = useState<AppleSync>('contacts')
  if (which && which !== last) setLast(which)
  const text = TEXTS[which ?? last]
  const host = window.location.hostname
  const email = propsOf(getThing(doc, user), 'email')
    .map(([, p]) => propValue(p).trim())
    .find(Boolean)
  const url = `${window.location.origin}/api/profil/${text.profile}.mobileconfig?user=${encodeURIComponent(email ?? '')}`

  return (
    <Dialog open={!!which} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="pr-8">
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>{text.about}</DialogDescription>
        </DialogHeader>
        {email ? (
          <>
            <a className={cn(buttonVariants(), 'h-11 w-full text-base')} href={profileLink(url)}>
              <Download /> Profil laden
            </a>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Tippe auf „Profil laden“ und dann auf „Zulassen“.</li>
              <li>
                Öffne die Einstellungen des iPhones. Oben steht <b className="font-medium">„Profil geladen“</b>. Tippe darauf und dann auf „Installieren“.
              </li>
              <li>Gib das Passwort für den Abgleich ein. Es ist für Kontakte und Termine dasselbe.</li>
              <li>Öffne die {text.app}-App. Beim ersten Mal kann es einen Moment dauern.</li>
            </ol>
            <CopyRow label="Öffnet sich nichts? Kopiere den Link und öffne ihn in Safari." value={url} short="Link kopieren" />
          </>
        ) : (
          <p className="rounded-xl bg-destructive/10 p-3 text-destructive">Trag zuerst eine E-Mail-Adresse bei dir selbst ein. Damit meldet sich das iPhone an.</p>
        )}
        <section>
          <h3 className="mb-1 font-medium">Gut zu wissen</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
            {text.good.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </section>
        {email && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 transition-transform group-open:rotate-90" /> Ohne Profil einrichten
            </summary>
            <div className="mt-2 space-y-2">
              <p className="text-muted-foreground">{text.account}</p>
              <CopyRow label="Server" value={host} />
              <CopyRow label="Benutzername" value={email} />
              <p className="text-muted-foreground">Passwort: das Passwort für den Abgleich.</p>
            </div>
          </details>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** A value to copy; `short` stands on the button instead of the value. */
function CopyRow({ label, value, short }: { label: string; value: string; short?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/60 py-1.5 pr-1.5 pl-3">
      <span className="min-w-0 text-muted-foreground">
        {label} {!short && <span className="block break-all text-foreground select-all">{value}</span>}
      </span>
      <button
        className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'shrink-0')}
        onClick={async () => {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? 'Kopiert' : (short ?? 'Kopieren')}
      </button>
    </div>
  )
}
