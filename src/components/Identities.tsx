import { useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { identitiesOf, USUAL } from '@/model/identities'
import { useMediaVersion } from '@/model/mediaStore'
import { choicesFor } from '@/model/profilePhoto'
import { MediaCrop } from './photo/MediaView'

/** Which identity of somebody is shown ('' as usual); undefined when they have no other one. */
export function useIdentity(id: string) {
  const { doc } = useApp()
  useMediaVersion()
  const [chosen, setChosen] = useState({ id, as: '' })
  const names = identitiesOf(doc, id)
  const as = chosen.id === id && names.includes(chosen.as) ? chosen.as : ''
  return { names, as: names.length ? as : undefined, setAs: (as: string) => setChosen({ id, as }) }
}

/** Somebody's best picture in an identity. */
export const identityPhoto = (doc: ReturnType<typeof useApp>['doc'], id: string, as: string) => choicesFor(doc, id, as)[0]

/** Switches between the identities of somebody: a small picture and a word each. */
export function IdentitySwitch({ id, names, as, onChange }: { id: string; names: string[]; as: string; onChange: (as: string) => void }) {
  const { doc } = useApp()
  return (
    <div role="radiogroup" aria-label="Identität" className="mt-2 flex max-w-full flex-wrap justify-center gap-1 rounded-3xl bg-black/5 p-1 dark:bg-white/10">
      {['', ...names].map((name) => {
        const pic = identityPhoto(doc, id, name)
        return (
          <button
            key={name}
            role="radio"
            aria-checked={name === as}
            className={cn('flex h-8 min-w-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition', pic && 'pl-1', name === as ? 'bg-background shadow-xs dark:bg-white/20' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => onChange(name)}
          >
            {pic && <MediaCrop m={pic.m} shape={pic.at} size={24} className="size-6 shrink-0 rounded-full" />}
            <span className="truncate">{name || USUAL}</span>
          </button>
        )
      })}
    </div>
  )
}
