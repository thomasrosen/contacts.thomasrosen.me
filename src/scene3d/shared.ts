import { useEffect, useState } from 'react'
import type { Lens } from './frame'
import { inOrder, readPhotos, type Photo } from './photos'
import { hasWebGpu, PHOTOS, small, type Quality } from './reconstruct'

export const QUALITIES: { value: Quality; label: string }[] = [
  { value: 'quick', label: 'Schnell' },
  { value: 'normal', label: 'Normal' },
  { value: 'fine', label: 'Fein' },
]

/** What went wrong, in words that say what to do next. */
export function reason(e: unknown) {
  const text = e instanceof Error ? e.message : String(e)
  if (/overlap|sparse|enough matches|candidate|initialization/i.test(text)) return 'Die Fotos passen nicht genug zusammen. Nimm mehr Fotos vom selben Ort, die sich deutlich überlappen.'
  if (/memory|exceed|device|lost/i.test(text)) return 'Der Speicher der Grafikkarte reicht nicht. Nimm weniger Fotos oder „Schnell“.'
  return `Das hat nicht geklappt: ${text}`
}

/** Keeps the screen on while something is computed. */
export function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined, over = false
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then((l) => (over ? void l.release() : (lock = l)), () => {})
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [on])
}

/** A range input on dark ground. */
export const TRACK = 'h-6 w-full cursor-pointer appearance-none bg-transparent accent-white [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-white/30 [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-white/30 [&::-webkit-slider-thumb]:-mt-2 [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white'

export function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** The chosen photos, and what is to be said about them. */
export function usePhotos() {
  const [photos, setPhotos] = useState<Photo[]>([])
  /** what is being read right now */
  const [reading, setReading] = useState<string>()
  /** for the photos that do not say it themselves */
  const [lens, setLens] = useState<Lens>('auto')
  const [note, setNote] = useState<string>()

  const add = async (files: File[]) => {
    setReading('Fotos lesen …')
    setNote(undefined)
    const { photos: found, unreadable } = await readPhotos(files, Math.max(3, (small() ? 100 : PHOTOS.max) - photos.length), setReading)
    const all = [...photos, ...found]
    for (const p of all.slice(PHOTOS.max)) URL.revokeObjectURL(p.url)
    setPhotos(inOrder(all.slice(0, PHOTOS.max)))
    setReading(undefined)
    const notes = [unreadable && `${unreadable} ${unreadable === 1 ? 'Datei' : 'Dateien'} kann dieser Browser nicht lesen. HEIC geht in Safari, sonst als JPG exportieren.`, all.length > PHOTOS.max && `Nur die ersten ${PHOTOS.max} Fotos werden verwendet.`]
    setNote(notes.filter(Boolean).join(' ') || undefined)
  }
  const remove = (photo: Photo) => {
    URL.revokeObjectURL(photo.url)
    setPhotos(photos.filter((p) => p !== photo))
  }
  return { photos, setPhotos, lens, setLens, reading, note, setNote, add, remove }
}

export function useSupported() {
  const [supported, setSupported] = useState(true)
  useEffect(() => void hasWebGpu().then(setSupported), [])
  return supported
}
