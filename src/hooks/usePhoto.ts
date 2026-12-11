import { useEffect, useState } from 'react'
import { cachedPhotoSrc, onPhotosChanged, photoSrc } from '@/model/photos'

/** Local object URL of a photo (cached offline), undefined while loading or missing. */
export function usePhotoSrc(id: string | undefined) {
  const [src, setSrc] = useState<string | undefined>(() => (id ? cachedPhotoSrc(id) : undefined))
  useEffect(() => {
    if (!id) {
      setSrc(undefined)
      return
    }
    let alive = true
    const load = () => {
      const cached = cachedPhotoSrc(id)
      if (cached) setSrc(cached)
      else photoSrc(id).then((s) => alive && setSrc(s ?? undefined))
    }
    load()
    const off = onPhotosChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [id])
  return src
}
