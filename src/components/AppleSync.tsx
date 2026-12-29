import { tr } from '@/i18n'
import { trx } from '@/i18n/rich'
import { ChevronRight, Download } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { getThing, propEnded, propsOf, propValue } from '@/model/ops'
import { useOutside } from '@/hooks/useOutside'
import { cn } from '@/lib/utils'
import { CopyRow } from './CopyRow'
import { HelpButton } from './Help'

export type AppleSync = 'contacts' | 'calendar'

const TEXTS: Record<AppleSync, { title: string; about: string; profile: string; app: string; account: string; good: ReactNode[] }> = {
  contacts: {
    title: tr('appleSync.contacts-title'),
    about: tr('appleSync.contacts-about'),
    profile: 'kontakte',
    app: tr('common.contacts'),
    account: tr('appleSync.contacts-account'),
    good: [
      tr('appleSync.contacts-default'),
      tr('appleSync.contacts-delay'),
      tr('appleSync.contacts-delete'),
    ],
  },
  calendar: {
    title: tr('appleSync.events-title'),
    about: tr('appleSync.events-about'),
    profile: 'kalender',
    app: tr('common.calendar'),
    account: tr('appleSync.events-account'),
    good: [
      <>
        {trx('appleSync.events-calendar', { x: <b className="font-medium text-foreground">{tr('appleSync.events-no-invitations')}</b> })}
      </>,
      tr('appleSync.events-guests'),
      tr('appleSync.events-older'),
      tr('appleSync.events-inexact'),
      tr('appleSync.events-delete'),
    ],
  },
}

/** An installed web app can't install profiles, only Safari can: this makes the iPhone open the link there. */
const profileLink = (url: string) => ('standalone' in navigator && navigator.standalone ? url.replace(/^https:/, 'x-safari-https:') : url)

/**
 * How to add the contacts or the events to an iPhone or a Mac (src/server/carddav.ts, src/server/caldav.ts):
 * a configuration profile that fills in everything but the password (src/server/profiles.ts), or by hand.
 */
export function AppleSyncDialog({ which, onClose, doc, user }: { which: AppleSync | null; onClose: () => void; doc: Y.Doc; user: string }) {
  // the text stays while the dialog fades out
  const [last, setLast] = useState<AppleSync>('contacts')
  if (which && which !== last) setLast(which)
  const text = TEXTS[which ?? last]
  const at = useOutside(!!which), { host } = new URL(at.url)
  const email = propsOf(getThing(doc, user), 'email')
    .sort(([, a], [, b]) => Number(propEnded(a)) - Number(propEnded(b)))
    .map(([, p]) => propValue(p).trim())
    .find(Boolean)
  const url = `${at.url}/api/profil/${text.profile}.mobileconfig?user=${encodeURIComponent(email ?? '')}`

  return (
    <Dialog open={!!which} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="pr-8">
          <div className="flex items-center gap-1">
            <DialogTitle>{text.title}</DialogTitle>
            <HelpButton id="iphone" size="sm" onOpen={onClose} />
          </div>
          <DialogDescription>{text.about}</DialogDescription>
        </DialogHeader>
        {at.noPassword ? (
          <p className="rounded-xl bg-destructive/10 p-3 text-destructive">{tr('appleSync.own-password-first')}</p>
        ) : email ? (
          <>
            <a className={cn(buttonVariants(), 'h-11 w-full text-base')} href={profileLink(url)}>
              <Download /> {tr('appleSync.load-profile')}
            </a>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>{tr('appleSync.step-load')}</li>
              <li>
                {trx('appleSync.step-install', { x: <b className="font-medium">{tr('appleSync.profile-loaded')}</b> })}
              </li>
              <li>{at.own ? tr('appleSync.own-password') : tr('appleSync.step-password')}</li>
              <li>{tr('appleSync.step-open', { app: text.app })}</li>
            </ol>
            <CopyRow label={tr('appleSync.nothing-opens')} value={url} short={tr('appleSync.copy-link')} />
          </>
        ) : (
          <p className="rounded-xl bg-destructive/10 p-3 text-destructive">{tr('appleSync.email-first')}</p>
        )}
        <section>
          <h3 className="mb-1 font-medium">{tr('appleSync.good-to-know')}</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
            {at.own && <li>{tr(at.onlyHere ? 'appleSync.own-only-here' : 'appleSync.own-network')}</li>}
            {text.good.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </section>
        {email && !at.noPassword && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 transition-transform group-open:rotate-90" /> {tr('appleSync.without-profile')}
            </summary>
            <div className="mt-2 space-y-2">
              <p className="text-muted-foreground">{text.account}</p>
              <CopyRow label={tr('appleSync.server')} value={host} />
              <CopyRow label={tr('common.username')} value={email} />
              <p className="text-muted-foreground">{at.own ? tr('appleSync.own-password') : tr('appleSync.password-is')}</p>
            </div>
          </details>
        )}
      </DialogContent>
    </Dialog>
  )
}
