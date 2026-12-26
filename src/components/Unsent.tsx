import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { Download } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { downloadChanges } from '@/model/backup'
import { onMediaChange } from '@/model/mediaStore'
import { currentSync } from '@/model/sync'
import { askServer, serverHas, unsentFiles, unsentUpdate } from '@/model/unsent'
import { countUnsent, unsentIn, type Unsent } from '@/model/unsentIn'

/** so many stand in the list; the number above counts all */
const SHOWN = 300

export type UnsentState = { /** undefined: still being looked up */ list?: Unsent[]; /** the server answered just now */ online?: boolean; /** the address book has changes (not only files) */ inBook: boolean }

/** What only this device has, kept up to date while `on`. */
export function useUnsent(on: boolean): UnsentState {
  const [state, setState] = useState<UnsentState>({ inBook: false })
  useEffect(() => {
    if (!on) return
    let alive = true, online: boolean | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const sync = currentSync()
    const read = () => {
      const has = serverHas(), book = sync && has ? unsentIn(sync.doc, has) : []
      if (alive) setState({ list: [...book, ...unsentFiles()], online, inBook: book.length > 0 })
    }
    const ask = async () => {
      if (sync) online = await askServer(sync.key)
      read()
    }
    // sent or changed meanwhile
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void ask(), 1000)
    }
    void ask()
    const every = setInterval(() => void ask(), 10_000), off = onMediaChange(soon)
    sync?.doc.on('update', soon)
    return () => {
      alive = false
      clearTimeout(timer)
      clearInterval(every)
      off()
      sync?.doc.off('update', soon)
    }
  }, [on])
  return state
}

/** The changes that only this device has, one under the other. */
export function UnsentList({ list, className }: { list: Unsent[]; className?: string }) {
  return (
    <ul className={cn('w-full divide-y divide-foreground/10 overflow-y-auto overscroll-contain rounded-2xl bg-muted px-4 text-left text-sm', className)}>
      {list.slice(0, SHOWN).map((x) => (
        <li key={x.id} className="py-2.5 wrap-anywhere">
          <p>
            <span className="font-medium">{x.title}</span>
            {x.kind && <span className="text-muted-foreground"> · {x.kind}</span>}
          </p>
          {x.what.map((what) => (
            <p key={what} className="whitespace-pre-line text-muted-foreground">
              {what}
            </p>
          ))}
        </li>
      ))}
      {list.length > SHOWN && <li className="py-2.5 text-muted-foreground">und {list.length - SHOWN} weitere</li>}
    </ul>
  )
}

/** „3 Änderungen noch nicht übertragen“ */
export const unsentTitle = (list: Unsent[]) => {
  const n = countUnsent(list)
  return `${n.toLocaleString('de')} ${n === 1 ? 'Änderung' : 'Änderungen'} noch nicht übertragen`
}

/** Saves only these changes as a file. */
export const DownloadChanges = ({ doc }: { doc: Y.Doc }) => (
  <Button variant="secondary" size="lg" className="h-11 w-full text-base" onClick={() => downloadChanges(unsentUpdate(doc))}>
    <Download /> Änderungen herunterladen
  </Button>
)
