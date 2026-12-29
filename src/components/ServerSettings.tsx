import { useEffect, type ReactNode } from 'react'
import { create } from 'zustand'
import { AppWindow, ChevronLeft, ChevronRight, HardDrive, X } from '@/components/icons'
import { tr } from '@/i18n'
import { useAppUpdate } from '@/model/appUpdate'
import { desktop, joinHere, useDesktop } from '@/model/desktop'
import { SwitchRow } from './calendar/setting-row'
import { ComputerPage } from './DesktopSettings'
import { Group } from './Grouped'
import { ListRow, RowText } from './ListRow'
import { ServerList, ServerPage, SignedIn, useServers } from './ServerList'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { DESKTOP_APP, UpdateGroup } from './Updates'

/*
 * What this app is connected with, and which version of everything runs: a short list, and a page of its
 * own for each server and for the devices that are signed in. What is being sent stands in SyncOverview.tsx.
 */

/** `page`: a server (its key), 'devices', or nothing for the list. */
const useOpen = create<{ open: boolean; page?: string }>(() => ({ open: false }))
export const useServersOpen = () => useOpen((s) => s.open)
export const openServers = () => useOpen.setState({ open: true, page: undefined })
const go = (page?: string) => useOpen.setState({ page })
const close = () => {
  // whoever saw the update here need not be asked again right away
  if (['ready', 'downloading'].includes(useAppUpdate.getState().phase)) useAppUpdate.setState({ snoozed: true })
  useOpen.setState({ open: false })
}

export function ServerSettings({ page, onPage: open = go, onClose = close }: { page?: string; onPage?: (page?: string) => void; onClose?: () => void }) {
  const servers = useServers(), mine = useDesktop(), row = servers.rows.find((r) => r.key === page)
  const inside = page === 'devices' || !!row
  const content: ReactNode =
    page === 'devices' ? (
      <SignedIn />
    ) : row?.own === 'computer' && mine ? (
      <ComputerPage state={mine} row={row} />
    ) : row ? (
      <ServerPage key={row.key} row={row} servers={servers} />
    ) : (
      <>
        <UpdateGroup />
        <ServerList servers={servers} onOpen={open} />
        <Group>
          <ListRow onClick={() => open('devices')} className="py-2.5">
            <AppWindow className="size-5 text-muted-foreground" />
            <RowText title={tr('servers.signed-in')} />
            <ChevronRight className="size-4 text-muted-foreground" />
          </ListRow>
          {mine && <SwitchRow label={tr('archive.login-start')} checked={mine.settings.atLogin} onChange={(atLogin) => void desktop!.setApp({ atLogin })} />}
          {!mine && (
            <a href={DESKTOP_APP} className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50">
              <HardDrive className="size-5 text-muted-foreground" />
              <RowText title={tr('settings.desktop-app')} sub={tr('settings.desktop-app-about')} />
            </a>
          )}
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
        title={page === 'devices' ? tr('servers.signed-in') : (row?.name ?? tr('servers.window'))}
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
  const state = useDesktop(), { open, page } = useOpen(), wanted = state?.open, { state: running, id, database } = state?.report ?? {}
  useEffect(() => {
    if (!wanted) return
    openServers()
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
      {open && <ServerSettings page={page} />}
    </SheetDialog>
  )
}
