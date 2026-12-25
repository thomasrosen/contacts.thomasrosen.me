import { useEffect, useState } from 'react'
import { cachedFrame, cachedMediaSrc, frameSrc, mediaSrc } from '@/model/mediaStore'
import { turnOf, type Media, type PreviewSize } from '@/model/media'

/** Object URL of a preview, undefined while it loads or when there is none. */
export function useMediaSrc(m: Media | undefined, size: PreviewSize, on = true) {
  const key = m && on ? `${m.id}/${size}/${m.preview}/${m.ready}/${turnOf(m)}` : ''
  const known = m && on ? cachedMediaSrc(m, size) : undefined
  const [loaded, setLoaded] = useState<{ key: string; src: string } | null>(null)
  useEffect(() => {
    if (!m || !on || known) return
    let alive = true
    void mediaSrc(m, size).then((src) => alive && src && setLoaded({ key, src }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !!known])
  return known ?? (loaded?.key === key ? loaded.src : undefined)
}

/** Object URL of the picture at that second of a video, undefined while it is taken out of it. */
export function useFrameSrc(m: Media, at: number | undefined) {
  const key = at === undefined ? '' : `${m.id}/${at}/${m.ready}`
  const known = at === undefined ? undefined : cachedFrame(m.id, at)
  const [loaded, setLoaded] = useState<{ key: string; src: string } | null>(null)
  useEffect(() => {
    if (at === undefined || known) return
    let alive = true
    void frameSrc(m, at).then((src) => alive && src && setLoaded({ key, src }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !!known])
  return known ?? (loaded?.key === key ? loaded.src : undefined)
}
