import { useMemo } from 'react'
import { create } from 'zustand'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import type { Media } from '@/model/media'
import type { Noise } from '@/model/soundKinds'
import { voicesIn } from '@/model/voiceNames'
import { noisesOf, type Voice } from '@/model/voices'

/** Which video is played and where it is, for what stands next to it. */
export const usePlayed = create<{ id: string; at: number }>(() => ({ id: '', at: 0 }))

/** Who speaks in a recording or video, and what else is to be heard. */
export function useVoices(m: Media): { voices: Voice[]; sounds: Noise[] } {
  const { doc } = useApp(), names = useDocVersion(doc, { throttleMs: 1000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ voices: voicesIn(doc, m), sounds: noisesOf(m) }), [doc, m, names])
}
export const soundName = (n: Noise) => tr(`sounds.${n.kind}`)
