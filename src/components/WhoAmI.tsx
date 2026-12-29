import { tr } from '@/i18n'
import { ChevronLeft, ImagePlus, Loader, UserPlus } from '@/components/icons'
import { useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addProfilePhoto } from '@/model/profilePhoto'
import { thingRank } from '@/model/fuzzy'
import { useDocVersion } from '@/hooks/useY'
import { collator, createThing, displayName, liveThings, personSubInfo, uid } from '@/model/ops'
import { KIND } from '@/model/schema'
import { ThingAvatar } from './ThingAvatar'

/**
 * Second login step: pick yourself from the people in the network (or add yourself).
 * Everything you change is then recorded under that person.
 */
/** big address books: only this many rows, searching finds the rest */
const MAX_SHOWN = 100

export function WhoAmI({ doc, loading, onPick, onBack }: { doc: Y.Doc; /** not everybody may be here yet */ loading: boolean; onPick: (id: string) => void; onBack?: () => void }) {
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false), [picture, setPicture] = useState<{ file: File; url: string }>()
  const [given, setGiven] = useState('')
  const [family, setFamily] = useState('')
  useDocVersion(doc, { throttleMs: 200 })
  const people = liveThings(doc, KIND.person)
    .flatMap(([id, t]) => {
      const rank = thingRank(t, q)
      return rank === null ? [] : [{ id, t, rank, name: displayName(t), legacy: id.startsWith('user-') }]
    })
    .sort((a, b) => a.rank - b.rank || collator.compare(a.name, b.name))
  // an empty address book: nobody to choose from
  const first = !loading && !q && !people.length, form = creating || first
  const shown = people.slice(0, MAX_SHOWN).map((p) => ({ ...p, sub: personSubInfo(doc, p.id, p.t) }))

  return (
    <div className="fixed inset-x-0 top-(--seen-t) flex h-(--seen-h) items-center justify-center bg-muted/30 px-4 pt-(--free-t) pb-[max(1rem,var(--seen-b))]">
      <div className="flex max-h-full w-full max-w-md flex-col gap-3 rounded-2xl border bg-background p-5 shadow-sm">
        <div>
          {onBack && !creating && (
            <Button variant="ghost" size="sm" className="mb-2 -ml-2" onClick={onBack}>
              <ChevronLeft /> {tr('common.back')}
            </Button>
          )}
          <h1 className="text-lg font-semibold">{tr('whoAmI.title')}</h1>
          <p className="text-sm text-muted-foreground">{first ? tr('whoAmI.about-first') : tr('whoAmI.about')}</p>
        </div>
        {!form ? (
          <>
            <Input autoFocus className="h-10 text-base" placeholder={tr('whoAmI.search')} value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="-mx-2 min-h-0 flex-1 overflow-y-auto" style={{ maxHeight: '55svh' }}>
              {shown.map(({ id, t, name, legacy, sub }) => (
                <button key={id} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted" onClick={() => onPick(id)}>
                  <ThingAvatar thing={t} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{name}</span>
                    {(legacy || sub) && (
                      <span className="block truncate text-xs text-muted-foreground">{legacy ? tr('whoAmI.former-username') : sub}</span>
                    )}
                  </span>
                </button>
              ))}
              {people.length > MAX_SHOWN && <p className="px-2 py-2 text-xs text-muted-foreground">{tr('whoAmI.and-more', { x: people.length - MAX_SHOWN })}</p>}
              {loading && !people.length && (
                <p className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
                  <Loader className="size-4 animate-spin" /> {tr('common.contacts-loading')}
                </p>
              )}
              {!loading && !people.length && <p className="px-2 py-3 text-sm text-muted-foreground">{tr('whoAmI.nobody-found')}</p>}
            </div>
            <Button variant="secondary" className="h-10" onClick={() => setCreating(true)}>
              <UserPlus /> {tr('whoAmI.create-me')}
            </Button>
          </>
        ) : (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!given.trim() && !family.trim()) return
              const id = uid()
              createThing(
                doc,
                id,
                KIND.person,
                [
                  { key: 'givenName', value: given.trim() },
                  { key: 'familyName', value: family.trim() },
                ].filter((p) => p.value),
                id,
              )
              onPick(id)
              if (picture) void addProfilePhoto(doc, id, id, picture.file).catch((err) => console.error('picture', err))
            }}
          >
            <label className="mx-auto mb-1 grid cursor-pointer justify-items-center gap-2 text-sm text-blue-600 dark:text-blue-400">
              <span className="flex size-24 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground">{picture ? <img src={picture.url} alt="" className="size-full object-cover" /> : <ImagePlus className="size-8" />}</span>
              {tr('whoAmI.picture')}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) setPicture({ file, url: URL.createObjectURL(file) })
                }}
              />
            </label>
            <Input autoFocus className="h-10 text-base" placeholder={tr('common.first-name')} value={given} onChange={(e) => setGiven(e.target.value)} />
            <Input className="h-10 text-base" placeholder={tr('common.last-name')} value={family} onChange={(e) => setFamily(e.target.value)} />
            <div className="flex gap-2">
              {!first && (
                <Button type="button" variant="secondary" className="h-10 flex-1" onClick={() => setCreating(false)}>
                  {tr('common.back')}
                </Button>
              )}
              <Button type="submit" className="h-10 flex-1" disabled={!given.trim() && !family.trim()}>
                {tr('whoAmI.create-start')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
