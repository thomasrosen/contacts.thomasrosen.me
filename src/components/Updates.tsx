import { useEffect, useState } from 'react'
import { ChevronDown, Loader, RefreshCw } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { tr } from '@/i18n'
import { searchUpdate, takeUpdate, updateProgress, useAppUpdate } from '@/model/appUpdate'
import { whatsNew, type Release } from '@/model/changelog'
import { desktop, useDesktop } from '@/model/desktop'
import { order, VERSION } from '@/version'
import { ReleaseNotes } from './Changelog'
import { Group } from './Grouped'
import { ListRow, RowText } from './ListRow'
import { ProgressBar } from './LoadingScreen'

/*
 * New versions of what somebody has here: the app itself, and in the app for the computer the server that
 * runs there. They are looked for by themselves and are one update: one button takes both, and what is new
 * says what it is about. A new app for the computer is a thing of its own: on a Mac Sparkle replaces it
 * (src/desktop/sparkle.ts), on Windows it has to be downloaded by hand.
 */

/** The pages at GitHub where the apps for the Mac and for Windows are: there somebody sees what is loaded, and says so. */
export const DESKTOP_APPS = {
  mac: 'https://github.com/thomasrosen/contacts.thomasrosen.me/releases/tag/mac-app',
  windows: 'https://github.com/thomasrosen/contacts.thomasrosen.me/releases/tag/windows-app',
}

/** Is there one to be taken? */
export function useUpdates() {
  const { phase } = useAppUpdate(), update = useDesktop()?.update
  const app = phase === 'ready' || phase === 'downloading', server = update?.phase === 'ready', shell = !!update?.newApp || update?.phase === 'app-too-old'
  return { app, server, shell, any: app || server || shell }
}

/** Which version is here, and the button to take a newer one. `next`: the newest there is. */
function UpdateRow({ next }: { next?: string }) {
  const { phase, found, ...bytes } = useAppUpdate(), there = useUpdates(), mine = useDesktop(), server = mine?.update
  if (!there.app && !there.server) {
    const note = phase === 'failed' || server?.phase === 'failed' ? tr('settings.update-failed') : found === 'offline' ? tr('common.offline') : found === 'current' ? tr('settings.update-current') : ''
    return (
      <div className="flex min-h-14 items-center gap-3 px-3 py-2">
        <RowText title={tr('changelog.version', { version: VERSION })} />
        <span className="shrink-0 text-xs text-muted-foreground">{note}</span>
      </div>
    )
  }
  const from = there.server && order(mine!.version, VERSION) < 0 ? mine!.version : VERSION, to = next ?? (there.server ? server?.version : undefined)
  return (
    <div className="flex min-h-14 items-center gap-3 px-3 py-2">
      <RowText title={tr('update.available')} sub={to && to !== from ? tr('updates.to', { from, to }) : tr('changelog.version', { version: from })} wrap>
        {phase === 'downloading' && (
          <span className="mt-2 mb-1 block text-blue-600 dark:text-blue-400">
            <ProgressBar wide progress={updateProgress({ phase, ...bytes })} label={tr('update.title')} />
          </span>
        )}
      </RowText>
      <Button size="sm" onClick={() => void takeUpdate()}>
        {tr('updates.take')}
      </Button>
    </div>
  )
}

/** There is a new app for the computer: it opens Sparkle's window, or the page to download it from where there is no Sparkle. */
export function NewAppRow() {
  const mine = useDesktop(), update = mine?.update
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <RowText title={tr('desktop.new-app')} sub={update?.phase === 'app-too-old' ? tr('desktop.update-old-about') : mine?.takesApp ? undefined : tr('desktop.new-app-about')} wrap />
      {mine?.takesApp ? (
        <Button size="sm" onClick={() => void desktop?.do('take-app')}>
          {tr('updates.take')}
        </Button>
      ) : (
        <Button size="sm" nativeButton={false} render={<a href={DESKTOP_APPS[mine?.platform === 'win32' ? 'windows' : 'mac']} target="_blank" rel="noreferrer" />}>
          {tr('common.load')}
        </Button>
      )}
    </div>
  )
}

/** What is new in versions this app or the server here does not have yet; [] while there is nothing to take. */
export function useNews(on: boolean) {
  const [news, setNews] = useState<Release[]>([]), mine = useDesktop(), there = useUpdates()
  const server = there.server ? mine?.version : undefined
  useEffect(() => {
    if (!on) return setNews([])
    let alive = true
    void whatsNew(server).then((r) => alive && r.length && setNews(r))
    return () => void (alive = false)
  }, [on, server])
  return news
}

export function UpdateGroup() {
  const there = useUpdates(), news = useNews(there.any), [open, setOpen] = useState(false), [busy, setBusy] = useState(false)
  const search = () => {
    setBusy(true)
    void searchUpdate(true).finally(() => setBusy(false))
  }
  // whoever opens this wants to know
  useEffect(() => void searchUpdate(), [])
  return (
    <Group title={tr('updates.title')}>
      <UpdateRow next={news[0]?.version} />
      {there.shell && <NewAppRow />}
      {news.length > 0 && (
        <ListRow onClick={() => setOpen(!open)} aria-expanded={open}>
          <RowText title={tr('updates.news')} />
          <ChevronDown className={open ? 'size-4 rotate-180 text-muted-foreground' : 'size-4 text-muted-foreground'} />
        </ListRow>
      )}
      {open && news.map((r) => <ReleaseNotes key={r.version} release={r} />)}
      <ListRow onClick={search} disabled={busy} className="py-2.5">
        {busy ? <Loader className="size-5 animate-spin text-muted-foreground" /> : <RefreshCw className="size-5 text-muted-foreground" />}
        <RowText title={busy ? tr('settings.update-searching') : tr('settings.update-search')} sub={tr('updates.by-itself')} />
      </ListRow>
    </Group>
  )
}
