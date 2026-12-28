import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import { useState } from 'react'
import { useApp } from '@/context'
import { identitiesOf, usualName } from '@/model/identities'
import { useNicksOn } from '@/model/mediaMany'
import { useMediaVersion } from '@/model/mediaStore'
import { nickOf } from '@/model/ops'
import { choicesFor } from '@/model/profilePhoto'
import { Segmented } from './calendar/segmented'
import { MediaCrop } from './photo/MediaView'

/** By which nickname somebody is shown ('' as usual); undefined when no photo has one. */
export function useIdentity(id: string) {
  const { doc } = useApp()
  useMediaVersion()
  const [chosen, setChosen] = useState({ id, as: '' })
  const names = identitiesOf(doc, id, useNicksOn(doc, id))
  const as = chosen.id === id && names.includes(chosen.as) ? chosen.as : ''
  return { names, as: names.length ? as : undefined, setAs: (as: string) => setChosen({ id, as }) }
}

/** Somebody's best picture by a nickname. */
export const identityPhoto = (doc: ReturnType<typeof useApp>['doc'], id: string, as: string) => choicesFor(doc, id, as)[0]

/** Switches between the nicknames somebody is on photos by: a small picture and the name each. */
export function IdentitySwitch({ id, names, as, onChange }: { id: string; names: string[]; as: string; onChange: (as: string) => void }) {
  const { doc } = useApp()
  return (
    <Segmented
      fit
      wrap
      label={tr('common.nickname')}
      value={as}
      onChange={onChange}
      className="mt-2 bg-black/5 dark:bg-white/10"
      options={['', ...names].map((name) => {
        const pic = identityPhoto(doc, id, name), nick = nickOf(doc, id, name)
        return {
          value: name,
          title: wordText(doc, nick?.label ?? '') || undefined,
          label: (
            <>
              {pic && <MediaCrop m={pic.m} shape={pic.at} size={24} className="-ml-2 size-6 shrink-0 rounded-full" />}
              <span className="truncate">{nick?.name ?? usualName(doc, id)}</span>
            </>
          ),
        }
      })}
    />
  )
}
