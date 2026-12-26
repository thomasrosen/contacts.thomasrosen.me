import { tr } from '@/i18n'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMediaSrc } from '@/hooks/useMedia'
import type { Media } from '@/model/media'
import { photoRows } from './layout'
import { showPhoto } from './open'

/** So many of one group are shown at first; spread over all of them, so none of it is missing. */
const FEW = 12

/** Photos in rows from edge to edge, each in its own shape. A tap opens it, to page through `all`. */
export function PhotoRows({ photos, all }: { photos: Media[]; all: Media[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [whole, setWhole] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current!
    const read = () => setWidth(el.clientWidth)
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cut = !whole && photos.length > FEW + 2
  const shown = useMemo(() => (cut ? Array.from({ length: FEW }, (_, i) => photos[Math.round((i * (photos.length - 1)) / (FEW - 1))]) : photos), [cut, photos])
  const { rows, height } = useMemo(() => photoRows(shown, width, false, true, 220), [shown, width])
  const last = shown[shown.length - 1]
  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {rows.flatMap((r) =>
        r.tiles.map(({ m, left, w }) => {
          const more = cut && m === last
          return (
            <button
              key={m.id}
              data-media={m.id}
              className="absolute overflow-hidden rounded-lg bg-foreground/5 transition hover:brightness-95 active:scale-[0.98]"
              style={{ top: r.top, left, width: w, height: r.h }}
              title={more ? tr('common.show-all-n', { n: photos.length }) : m.props.title || tr('common.photo-open')}
              onClick={(e) => (more ? setWhole(true) : showPhoto(m.id, { from: e.currentTarget, list: all.map((x) => x.id) }))}
            >
              <Picture m={m} big={r.h * Math.min(devicePixelRatio, 2) > 420} />
              {more && <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-xl font-semibold text-white">+{photos.length - FEW + 1}</span>}
            </button>
          )
        }),
      )}
    </div>
  )
}

function Picture({ m, big }: { m: Media; big: boolean }) {
  const small = useMediaSrc(m, 400), large = useMediaSrc(m, 1600, big), src = large ?? small
  return src ? <img src={src} alt="" draggable={false} className="size-full object-cover" /> : null
}
