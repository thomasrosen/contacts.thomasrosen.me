import { useApp } from '@/context'
import { EMPTY_FILTER, filterActive, type Token } from '@/model/filter'
import { useUi } from '@/state/ui'

/*
 * Where the photos view is: the albums are its start. Whoever narrows the search down, there or in
 * another view, sees the photos that are left; from there it goes back to the albums.
 */

export function usePhotoPage(): 'all' | 'albums' | 'unnamed' {
  const { filter, view } = useApp()
  const page = useUi((u) => u.photoPage)
  return filterActive(filter) || view === 'trash' ? 'all' : page
}

/** The way back to the albums; null when they are open. */
export function useToAlbums() {
  const { filter, setView } = useApp()
  if (usePhotoPage() === 'albums') return null
  return () => {
    setView('all')
    useUi.getState().go({ photoPage: 'albums', filter: { ...EMPTY_FILTER, sort: filter.sort, showOrgs: filter.showOrgs } })
  }
}

/** Opens an album: the photos with this on them. */
export function useOpenAlbum() {
  const { filter, setView } = useApp()
  return (token: Token | null) => {
    setView('all')
    useUi.getState().go({ photoPage: 'all', filter: { ...filter, query: '', tokens: token ? [token] : [] } })
  }
}
