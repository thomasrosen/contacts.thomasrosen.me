import { useEffect, type ReactNode } from 'react'
import { create } from 'zustand'
import { AppWindow, ChevronLeft, ChevronRight, ExternalLink, HardDrive, Users, X } from '@/components/icons'
import { tr } from '@/i18n'
import { desktop, joinHere, useDesktop } from '@/model/desktop'
import { AccountList, useAccounts } from './Accounts'
import { SwitchRow } from './calendar/setting-row'
import { ComputerPage } from './DesktopSettings'
import { Group } from './Grouped'
import { openInbox } from './Inbox'
import { ListRow, RowText } from './ListRow'
import { ServerList, ServerPage, SignedIn, useServers } from './ServerList'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { DESKTOP_APPS } from './Updates'

/*
 * What this app is connected with, and which version of everything runs: a short list, and a page of its
 * own for each server, for the accounts and for the devices that are signed in. What is being sent stands in SyncOverview.tsx.
 */

/** `page`: a server (its key), 'devices', 'accounts', or nothing for the list. */
const useOpen = create<{ open: boolean; page?: string; /** in the list: where to ask for the password at once */ again?: string }>(() => ({ open: false }))
/** `again`: the address of a server somebody is signed out at. */
export const openServers = (again?: string) => useOpen.setState({ open: true, page: undefined, again })
const go = (page?: string) => useOpen.setState({ page, again: undefined })
const close = () => useOpen.setState({ open: false })

export function ServerSettings({ page, again, onPage: open = go, onClose = close }: { page?: string; again?: string; onPage?: (page?: string) => void; onClose?: () => void }) {
  const servers = useServers(), mine = useDesktop(), [accounts] = useAccounts(), row = servers.rows.find((r) => r.key === page)
  const inside = page === 'devices' || page === 'accounts' || !!row
  const content: ReactNode =
    page === 'devices' ? (
      <SignedIn />
    ) : page === 'accounts' ? (
      <AccountList />
    ) : row?.own === 'computer' && mine ? (
      <ComputerPage state={mine} row={row} />
    ) : row ? (
      <ServerPage key={row.key} row={row} servers={servers} />
    ) : (
      <>
        <ServerList servers={servers} again={again} onOpen={open} />
        <Group>
          {accounts && (
            <ListRow onClick={() => open('accounts')} className="py-2.5">
              <Users className="size-5 text-muted-foreground" />
              <RowText title={tr('accounts.title')} />
              <ChevronRight className="size-4 text-muted-foreground" />
            </ListRow>
          )}
          <ListRow onClick={() => open('devices')} className="py-2.5">
            <AppWindow className="size-5 text-muted-foreground" />
            <RowText title={tr('servers.signed-in')} />
            <ChevronRight className="size-4 text-muted-foreground" />
          </ListRow>
          {mine && <SwitchRow label={tr('archive.login-start')} checked={mine.settings.atLogin} onChange={(atLogin) => void desktop!.setApp({ atLogin })} />}
        </Group>
        <Group>
          {([['settings.app-mac', DESKTOP_APPS.mac], ['settings.app-windows', DESKTOP_APPS.windows]] as const).map(([name, href]) => (
            <a key={name} href={href} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50">
              <HardDrive className="size-5 text-muted-foreground" />
              <RowText title={tr(name)} sub={tr('settings.app-about')} />
              <ExternalLink className="size-4 text-muted-foreground" />
            </a>
          ))}
        </Group>
      </>
    )
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          inside ? (
            <RoundButton title={tr('common.back')} onClick={() => open()}>
              <ChevronLeft />
            </RoundButton>
          ) : (
            <RoundButton title={tr('common.close')} onClick={onClose}>
              <X />
            </RoundButton>
          )
        }
        title={page === 'devices' ? tr('servers.signed-in') : page === 'accounts' ? tr('accounts.title') : (row?.name ?? tr('servers.window'))}
        help={page === 'accounts' ? 'accounts' : 'servers'}
        subtitle={row?.own === 'computer' && row.name !== tr('desktop.this-computer') ? tr('desktop.this-computer') : undefined}
      />
      {/* every page begins at its top */}
      <div key={page} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
        {content}
      </div>
      {servers.dialog}
    </div>
  )
}

/** Opened in the settings and by the menu of the app for the computer. There it also lets the window in to the files on this computer. */
export function ServerSettingsDialog() {
  const state = useDesktop(), { open, page, again } = useOpen(), wanted = state?.open, { state: running, id, database } = state?.report ?? {}
  useEffect(() => {
    if (!wanted) return
    if (wanted === 'updates') openInbox()
    else openServers()
    void desktop!.do('opened')
  }, [wanted])
  useEffect(() => {
    if (running !== 'running') return
    const join = () => void joinHere().catch(() => {})
    join()
    const timer = setInterval(join, 60_000)
    return () => clearInterval(timer)
  }, [running, id, database])
  return (
    <SheetDialog open={open} onOpenChange={(o) => (o ? openServers() : close())} label={tr('servers.window')}>
      {open && <ServerSettings page={page} again={again} />}
    </SheetDialog>
  )
}
