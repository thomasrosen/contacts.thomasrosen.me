import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, Loader, RefreshCw } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { tr } from '@/i18n'
import { searchUpdate, updateProgress, useAppUpdate } from '@/model/appUpdate'
import { whatsNew, type Release } from '@/model/changelog'
import { desktop, useDesktop } from '@/model/desktop'
import { VERSION } from '@/version'
import { ReleaseNotes } from './Changelog'
import { Group } from './Grouped'
import { ListRow, RowText } from './ListRow'
import { ProgressBar } from './LoadingScreen'

/*
 * New versions of what somebody has here: the app itself, and in the app for the computer the server that
 * runs there. They are looked for together and by themselves, but each is only taken when somebody says so.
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

function UpdateRow({ title, version, next, note, part, children }: { title: string; version: string; next?: string; note?: string; part?: number; children?: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-3 py-2">
      <RowText title={title} sub={next && next !== version ? tr('updates.to', { from: version, to: next }) : tr('changelog.version', { version })} wrap>
        {part !== undefined && (
          <span className="mt-2 mb-1 block text-blue-600 dark:text-blue-400">
            <ProgressBar wide progress={part} label={title} />
          </span>
        )}
      </RowText>
      {children ?? <span className="shrink-0 text-xs text-muted-foreground">{note}</span>}
    </div>
  )
}

/** One line for the app and one for the server, each with a button of its own. `next`: the newest version there is. */
export function UpdateRows({ next }: { next?: string }) {
  const { phase, found, ...bytes } = useAppUpdate(), mine = useDesktop(), there = useUpdates(), update = mine?.update
  return (
    <>
      <UpdateRow title={tr('desktop.app')} version={VERSION} next={there.app ? next : undefined} part={phase === 'downloading' ? updateProgress({ phase, ...bytes }) : undefined} note={phase === 'failed' ? tr('settings.update-failed') : found === 'offline' ? tr('common.offline') : found === 'current' ? tr('settings.update-current') : ''}>
        {there.app && (
          <Button size="sm" onClick={() => useAppUpdate.setState({ wanted: true })}>
            {tr('updates.take')}
          </Button>
        )}
      </UpdateRow>
      {mine && update && (
        <UpdateRow title={tr('desktop.server-on')} version={mine.version} next={there.server || update.phase === 'loading' ? update.version : undefined} note={update.phase === 'loading' ? tr('common.loading') : update.phase === 'failed' ? tr('settings.update-failed') : update.phase === 'none' && update.at ? tr('settings.update-current') : ''}>
          {there.server && (
            <Button size="sm" onClick={() => void desktop!.do('take-update')}>
              {tr('updates.take')}
            </Button>
          )}
        </UpdateRow>
      )}
      {there.shell && (
        <div className="flex items-center gap-3 px-3 py-2">
          <RowText title={tr('desktop.new-app')} sub={tr(update?.phase === 'app-too-old' ? 'desktop.update-old-about' : 'desktop.new-app-about')} wrap />
          <Button size="sm" nativeButton={false} render={<a href={DESKTOP_APPS[mine?.platform === 'win32' ? 'windows' : 'mac']} target="_blank" rel="noreferrer" />}>
            {tr('common.load')}
          </Button>
        </div>
      )}
    </>
  )
}

/** What is new in versions this app or this server does not have yet; [] while there is nothing to take. */
export function useNews(on: boolean) {
  const [news, setNews] = useState<Release[]>([]), { app } = useUpdates(), server = useDesktop()?.version
  const from = app || !server ? VERSION : server
  useEffect(() => {
    if (!on) return setNews([])
    let alive = true
    void whatsNew(from).then((r) => alive && r.length && setNews(r))
    return () => void (alive = false)
  }, [on, from])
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
      <UpdateRows next={news[0]?.version} />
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
