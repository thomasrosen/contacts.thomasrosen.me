import { Play } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { docKind, type Media } from '@/model/media'
import { textNow } from '@/model/mediaText'
import { WAVE_BARS } from '@/model/wave'
import { fileType } from '../photo/MediaView'

/* How a file looks among all the others: each kind as the thing it is, in a square. */

/** As large as fits into the square. */
const fitted = (ratio: number): CSSProperties => ({ aspectRatio: ratio, ...(ratio >= 1 ? { width: '100%' } : { height: '100%' }) })

/** The preview and its shape; some entries came without a size, then the picture tells it. */
function usePicture(m: Media, otherwise: number) {
  const src = useMediaSrc(m, 400)
  const [own, setOwn] = useState<{ id: string; ratio: number }>()
  const img = src && <img src={src} alt="" draggable={false} className="size-full object-cover" onLoad={({ currentTarget: i }) => i.naturalWidth && setOwn({ id: m.id, ratio: i.naturalWidth / i.naturalHeight })} />
  return { img, ratio: own?.id === m.id ? own.ratio : m.w && m.h ? m.w / m.h : otherwise }
}

/** Says that it can be played; the tap opens it. */
const PlaySign = () => (
  <span className="absolute inset-0 m-auto flex size-12 items-center justify-center rounded-full bg-black/50 text-white shadow-md backdrop-blur-sm">
    <Play className="ml-0.5 size-5.5 fill-current" />
  </span>
)

/** Like a print, as on the map: a white edge and a small shadow. */
function Picture({ m, film }: { m: Media; film: boolean }) {
  const { img, ratio } = usePicture(m, 1)
  return (
    <span data-media={m.id} className="relative block overflow-hidden rounded-[5px] border-[3px] border-white bg-neutral-200 shadow-[0_0_0_0.5px_rgb(0_0_0/0.12),0_2px_5px_rgb(0_0_0/0.2)] dark:bg-neutral-800" style={fitted(ratio)}>
      {img}
      {film && <PlaySign />}
    </span>
  )
}

const A4 = 210 / 297
/** A sheet of paper with its upper right corner folded over. Inside, `cqw` is a hundredth of its width. */
function Sheet({ ratio, children }: { ratio: number; children?: ReactNode }) {
  return (
    <span className="@container relative block [filter:drop-shadow(0_0_0.5px_rgb(0_0_0/0.45))_drop-shadow(0_2px_3px_rgb(0_0_0/0.2))]" style={fitted(ratio)}>
      <span className="absolute inset-0 overflow-hidden rounded-[3px] bg-white text-neutral-700 [clip-path:polygon(0_0,calc(100%-17cqw)_0,100%_17cqw,100%_100%,0_100%)]">{children}</span>
      {/* the back of the paper, darker towards the crease, and its shadow on the page */}
      <span className="absolute top-0 right-0 size-[17cqw] [filter:drop-shadow(-0.6cqw_1cqw_1cqw_rgb(0_0_0/0.28))]">
        <span className="absolute inset-0 rounded-bl-[2.5cqw] bg-[linear-gradient(45deg,#fff_0%,#f4f4f4_22%,#e2e2e2_40%,#c9c9c9_50%)] [clip-path:polygon(0_0,100%_100%,0_100%)]" />
      </span>
    </span>
  )
}

function Pdf({ m }: { m: Media }) {
  const { img, ratio } = usePicture(m, A4)
  return <Sheet ratio={ratio}>{img || <Word>PDF</Word>}</Sheet>
}
const Word = ({ children }: { children: ReactNode }) => <span className="flex size-full items-center justify-center text-[13cqw] font-semibold tracking-wide text-neutral-400">{children}</span>

function Text({ m, name }: { m: Media; /** what it says when nothing could be read */ name?: string }) {
  const text = textNow(m.id)?.parts.map((p) => p.text).join('\n').slice(0, 900).replace(/[*_#]+/g, '').trim()
  return <Sheet ratio={1}>{text ? <span className="block p-[9cqw] pr-[19cqw] text-[5.2cqw] leading-[1.5] break-words whitespace-pre-wrap">{text}</span> : name && <Word>{name}</Word>}</Sheet>
}

const card = '@container relative block size-full overflow-hidden rounded-xl bg-background shadow-[0_0_0_0.5px_rgb(0_0_0/0.14),0_2px_4px_rgb(0_0_0/0.1)] dark:bg-neutral-800'

/** The upper left corner of a table; it goes on to the right and below. */
function Table({ m }: { m: Media }) {
  const { table } = m.props
  const rows = table ? [table.columns.map((c) => c.name), ...table.sample] : []
  return (
    <span className={card}>
      <span className="absolute top-0 left-0 grid w-[122cqw] grid-cols-[11cqw_repeat(3,37cqw)] text-[5.3cqw] leading-none">
        {Array.from({ length: 6 }, (_, i) => [
          <span key={`${i}`} className="flex h-[18cqw] items-center justify-center border-r border-b bg-muted text-[5cqw] text-muted-foreground tabular-nums">{i || ''}</span>,
          ...Array.from({ length: 3 }, (_, j) => (
            <span key={`${i} ${j}`} className={cn('flex h-[18cqw] min-w-0 items-center border-r border-b px-[2.6cqw]', !i && 'bg-muted font-semibold')}>
              <span className="truncate leading-[1.4]">{rows[i]?.[j]}</span>
            </span>
          )),
        ])}
      </span>
    </span>
  )
}

/** How loud it is from its start to its end; flat until a device listened to it. */
function Audio({ m }: { m: Media }) {
  const wave = m.props.wave ?? Array<number>(WAVE_BARS).fill(0)
  return (
    <span className={card}>
      <span className="absolute inset-x-[8cqw] inset-y-[22cqw] flex items-center justify-between text-[#0a84ff]">
        {wave.map((v, i) => (
          <span key={i} className="w-[1.25cqw] rounded-full bg-current" style={{ height: `${Math.max(3, v)}%` }} />
        ))}
      </span>
      <PlaySign />
    </span>
  )
}

export function FileTile({ m }: { m: Media }) {
  const kind = docKind(m)
  return (
    <span className="flex aspect-square w-full items-center justify-center">
      {kind === 'image' || kind === 'video' ? <Picture m={m} film={kind === 'video'} /> : kind === 'pdf' ? <Pdf m={m} /> : kind === 'table' ? <Table m={m} /> : kind === 'audio' ? <Audio m={m} /> : kind === 'text' ? <Text m={m} /> : <Text m={m} name={fileType(m).slice(0, 5)} />}
    </span>
  )
}
