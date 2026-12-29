import { CommentLayer } from '@/components/comments/Comments'
import { GlassGroup } from '@/components/glass/GlassButton'
import { Loader, ExternalLink } from '@/components/icons'
import { bytes } from './format'
import { HereDot } from './Here'
import { useMarks, MarksLayer, setMarks } from './marks'
import { FileIcon, fileType } from './MediaView'
import { PhotoText } from './PictureText'
import { fromHere } from './share'
import { useAnySrc } from '@/hooks/useMedia'
import { tr } from '@/i18n'
import { isPicture, turnOf, type Media } from '@/model/media'
import { fullSrc, fileUrl } from '@/model/mediaPictures'
import { useState, useEffect } from 'react'
import { fitWidth } from './photoMove'

/** One picture in the row: as big as it fits, above it who is on it. */
export function Slide({ m, now, w, h, left, zoomed, show, compact }: { m: Media; now: boolean; w: number; h: number; left: number; zoomed: boolean; show: boolean; compact: boolean }) {
  const picture = isPicture(m), commenting = useMarks((s) => s.commenting)
  const preview = useAnySrc(m, 1600, picture)
  const turn = turnOf(m), [whole, setWhole] = useState({ turn, src: '' })
  const full = whole.turn === turn ? whole.src : ''
  const [natural, setNatural] = useState(0)
  useEffect(() => {
    if (!zoomed || full || !picture) return
    let alive = true
    void fullSrc(m).then(async (src) => {
      if (!src) return
      // shown when it is ready, so nothing flickers
      const img = new Image()
      img.src = src
      await img.decode().catch(() => {})
      if (alive) setWhole({ turn, src })
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomed, full, turn])
  const src = full || preview
  const ratio = m.w && m.h ? m.w / m.h : natural || 1.5
  const fw = fitWidth(m, w, h, ratio)
  return (
    // clipped at the sides: what fills the room at the top does not reach into the next one
    <div className="absolute inset-y-0 flex items-center justify-center max-lg:overflow-x-clip" style={{ left, width: w }}>
      {picture && (src || m.preview !== 'client') ? (
        <div data-frame data-now={now || undefined} className="relative shrink-0 will-change-transform" style={{ width: fw, height: fw / ratio }}>
          {src ? (
            <img src={src} alt={m.props.title ?? ''} draggable={false} className="pointer-events-none size-full object-contain" onLoad={(e) => !m.w && setNatural(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
          ) : (
            <span className="flex size-full items-center justify-center bg-foreground/5">
              <Loader className="size-6 animate-spin text-muted-foreground" />
            </span>
          )}
        </div>
      ) : (
        <div data-frame data-now={now || undefined} className="flex max-w-80 flex-col items-center gap-3 px-6 text-center">
          <FileIcon m={m} className="size-20 text-muted-foreground" />
          <p className="max-w-full font-medium break-words select-text">{m.name}</p>
          <p className="text-sm text-muted-foreground">{[fileType(m), bytes(m.size)].filter(Boolean).join(' · ')}</p>
          {m.ready && (
            <GlassGroup as="a" href={fileUrl(m.id)} onClick={(e: React.MouseEvent) => fromHere(e, m)} target="_blank" rel="noreferrer" className="mt-2 h-11 gap-2 px-5 text-sm font-medium">
              <ExternalLink className="size-4" /> {tr('common.open')}
            </GlassGroup>
          )}
        </div>
      )}
      {picture && now && src && (
        // not inside the picture: that is one bitmap to the browser, blown up when zoomed in. This one really gets bigger, so lines and names are drawn sharp
        <div
          data-over
          className="pointer-events-none absolute top-1/2 left-1/2"
          style={{ width: `calc(${fw}px * var(--z, 1))`, height: `calc(${fw / ratio}px * var(--z, 1))`, transform: 'translate(calc(-50% + var(--x, 0px)), calc(-50% + var(--y, 0px)))' }}
        >
          <PhotoText m={m} ratio={ratio} compact={compact} />
          <MarksLayer m={m} show={show} />
          <CommentLayer on={m.id} adding={commenting} onAdded={() => setMarks({ commenting: false })} />
          <HereDot m={m} />
        </div>
      )}
    </div>
  )
}
