import { useApp } from '@/context'
import { EMPTY_FILTER, type Token } from '@/model/filter'
import { photoPageOf, stepOf, useUi, type PhotoPage } from '@/state/ui'

/*
 * Where the photos view is: the albums are its start. Whoever narrows the search down, there or in
 * another view, sees the photos that are left; back leads to the albums again (`albumsBefore` in state/ui.ts).
 */

export function usePhotoPage(): PhotoPage {
  const { filter, view } = useApp()
  const page = useUi((u) => u.photoPage)
  return photoPageOf({ photoPage: page, filter, trash: view === 'trash' })
}

/** The photos view was chosen again while it is open: to its start. */
export function toAlbums() {
  const u = useUi.getState(), { sort, showOrgs } = u.filter
  if (photoPageOf(stepOf(u)) === 'albums') return
  u.set({ view: 'all' })
  u.go({ photoPage: 'albums', filter: { ...EMPTY_FILTER, sort, showOrgs } })
}

/** Opens an album: the photos with this on them. */
export function useOpenAlbum() {
  const { filter, setView } = useApp()
  return (token: Token | null) => {
    setView('all')
    useUi.getState().go({ photoPage: 'all', filter: { ...filter, query: '', tokens: token ? [token] : [] } })
  }
}
