import { tr } from '@/i18n'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { IconButton } from '@/components/IconButton'
import { X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { fmtBytes } from '@/lib/bytes'
import { changeModel, modelHomes, type ModelHome } from '@/model/ai'
import type { HomeModel } from '@/model/aiTasks'
import { sources } from '@/model/servers'
import { wakeVoices } from '@/model/voiceScan'
import { Group } from './Grouped'

/** Where a model would be used: offers to load it, until it is there or not wanted. `part`: it is being loaded, 0 to 1. */
export function ModelOffer({ title, about, part, onLoad, onClose }: { title: string; about: string; part?: number; onLoad: () => void; /** does not load it, or stops */ onClose: () => void }) {
  const loading = part !== undefined
  return (
    <Group>
      <div className="flex items-center gap-2 py-2.5 pr-2 pl-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-xs text-muted-foreground">{about}</p>
          {loading && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${part * 100}%` }} />
            </div>
          )}
        </div>
        {!loading && (
          <Button size="sm" className="rounded-full" onClick={onLoad}>
            {tr('common.load')}
          </Button>
        )}
        <IconButton title={loading ? tr('common.cancel') : tr('common.do-not-load')} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
    </Group>
  )
}

// ---------------------------------------------------------------- on a computer at home

const useList = create<{ list: ModelHome[] }>(() => ({ list: [] }))
const isReady = (list: ModelHome[]) => list.some((h) => h.models.some((m) => m.state === 'ready'))
let looking: Promise<void> | undefined
const look = () =>
  (looking ??= modelHomes()
    .then((list) => {
      const { list: old } = useList.getState(), before = isReady(old)
      // one that does not answer for a moment goes on loading all the same
      const away = old.filter((h) => h.models.some((m) => m.state === 'loading') && !list.some((x) => x.url === h.url) && sources().some((s) => s.url === h.url))
      useList.setState({ list: [...list, ...away] })
      if (!before && isReady(list)) wakeVoices()
    })
    .catch((err) => console.warn('models', err))
    .finally(() => (looking = undefined)))

/** The computers at home that can run models, up to date as long as `on`. */
export function useModelHomes(on = true): ModelHome[] {
  const { list } = useList(), loading = list.some((h) => h.models.some((m) => m.state === 'loading' || m.state === 'failed'))
  useEffect(() => void (on && look()), [on])
  // one that failed is tried again there by itself
  useEffect(() => {
    if (!on || !loading) return
    const timer = setInterval(() => void look(), 2000)
    return () => clearInterval(timer)
  }, [on, loading])
  return list
}
/** Loads one there or deletes it. */
export async function setModel(url: string, change: Parameters<typeof changeModel>[1]) {
  try {
    await changeModel(url, change)
  } finally {
    await looking
    await look()
  }
}
/** How it stands there, in words. */
export const modelState = (m: HomeModel) => (m.state === 'failed' ? tr(m.room ? 'archive.speech-no-room' : 'archive.speech-failed') : m.state === 'loading' ? tr('factsOffer.loading', { Math: Math.floor((m.part ?? 0) * 100) }) : fmtBytes(m.bytes))

const REFUSED = 'speechOffer'
/** At a recording without a transcript: the model that would write it down on a computer at home. */
export function SpeechOffer() {
  const homes = useModelHomes(), [refused, setRefused] = useState(() => localStorage.getItem(REFUSED) === 'no'), [failed, setFailed] = useState(false)
  const all = homes.flatMap((h) => h.models.filter((m) => m.job === 'speech').map((m) => ({ ...m, home: h })))
  // one that is chosen already, else the recommended one, which comes first
  const m = all.find((x) => x.state !== 'none') ?? all[0]
  if (!m || m.state === 'ready' || (m.state === 'none' && refused)) return null
  const change = (what: Parameters<typeof changeModel>[1]) => {
    setFailed(false)
    setModel(m.home.url, what).catch(() => setFailed(true))
  }
  return (
    <ModelOffer
      title={tr('ai.speech-offer', { name: m.home.name })}
      about={failed ? tr('common.load-failed') : m.state === 'none' ? tr('ai.speech-offer-about', { bytes: fmtBytes(m.bytes) }) : modelState(m)}
      part={m.state === 'loading' ? (m.part ?? 0) : undefined}
      onLoad={() => change({ load: m.id })}
      onClose={() => {
        if (m.state !== 'none') return change({ remove: m.id })
        localStorage.setItem(REFUSED, 'no')
        setRefused(true)
      }}
    />
  )
}
