import { ALL_FORMATS, AudioSampleSink, BlobSource, BufferTarget, CanvasSink, Conversion, EncodedPacketSink, Input, Mp4OutputFormat, Output, Quality, UrlSource, type InputVideoTrack } from 'mediabunny'
import { TAKEN, type Camera, type MediaProps } from './media'
import { uid } from './ops'

/*
 * What has to be done with a video, all of it in the browser with the video hardware of the
 * device (WebCodecs, through Mediabunny; loaded only when there is a video): what it says about
 * itself, a picture of it, and a small version that plays everywhere while it still loads. The
 * server only stores and hands out pieces, so none of it costs anything.
 */

/** 720p, about 15 MB a minute */
const SHORT_SIDE = 720
const BITRATE = 2_000_000
/** H.264 of at most this is left as it is */
const GOOD_BITRATE = 3_500_000
/** jumping to a point starts at the last whole picture before it */
const WHOLE_EVERY = 2

/** A file on this device, or the address of one on the server (only the parts needed are loaded). */
export type VideoSource = Blob | string
const open = (source: VideoSource) =>
  new Input({ formats: ALL_FORMATS, source: typeof source === 'string' ? new UrlSource(source, { getRetryDelay: (n) => (n < 3 ? 2 : null) }) : new BlobSource(source) })

async function withVideo<T>(source: VideoSource, f: (input: Input, track: InputVideoTrack) => Promise<T>): Promise<T | null> {
  const input = open(source)
  try {
    const track = await input.getPrimaryVideoTrack()
    return track && (await f(input, track))
  } finally {
    input.dispose()
  }
}

const two = (n: number) => String(n).padStart(2, '0')

/** Length, size, date, place and camera; null when it can't be read. */
export async function readVideo(source: VideoSource): Promise<{ props: MediaProps; w: number; h: number } | null> {
  return withVideo(source, async (input, track) => {
    const seconds = await input.computeDuration()
    const props: MediaProps = { video: { seconds: Math.round(seconds * 10) / 10 } }
    const tags = await input.getMetadataTags().catch(() => null)
    const raw = (key: string) => {
      const v = tags?.raw?.[`com.apple.quicktime.${key}`]
      return typeof v === 'string' ? v.trim() : ''
    }
    // the iPhone writes the time where it was, others only a moment
    const own = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)/.exec(raw('creationdate'))?.[1]
    const d = tags?.date
    const value = own ?? (d && d.getFullYear() > 1970 ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}` : '')
    if (value) props.dates = [{ id: uid(), label: TAKEN, value }]
    // "+50.7374+007.0982+062.000/"
    const at = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(raw('location.ISO6709'))
    if (at) props.geo = `${Number(at[1]).toFixed(6)},${Number(at[2]).toFixed(6)}`
    const camera: Camera = { ...(raw('make') ? { make: raw('make') } : {}), ...(raw('model') ? { model: raw('model') } : {}) }
    if (camera.model) props.camera = camera
    return { props, w: await track.getDisplayWidth(), h: await track.getDisplayHeight() }
  }).catch(() => null)
}

/** How loud a long recording is at `count` places, without loading or unpacking all of it. */
export async function soundAt(source: VideoSource, count: number): Promise<{ loud: Float32Array; seconds: number }> {
  const input = open(source)
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) throw new Error('no sound that can be read')
    const start = await track.getFirstTimestamp(), end = await track.computeDuration(), loud = new Float32Array(count)
    let i = 0
    for await (const sample of new AudioSampleSink(track).samplesAtTimestamps(Array.from(loud, (_, k) => start + ((k + 0.5) / count) * (end - start)))) {
      if (sample) {
        const options = { planeIndex: 0, format: 'f32-planar' } as const, part = new Float32Array(sample.allocationSize(options) / 4)
        sample.copyTo(part, options)
        sample.close()
        loud[i] = Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / (part.length || 1))
      }
      i++
    }
    return { loud, seconds: Math.round(end * 10) / 10 }
  } finally {
    input.dispose()
  }
}

/** A picture that stands for it: from near the beginning, but not a black one. */
export async function videoPicture(source: VideoSource): Promise<ImageBitmap | null> {
  return withVideo(source, async (input, track) => {
    if (!(await track.canDecode())) return null
    const start = await track.getFirstTimestamp(), length = await input.computeDuration()
    const sink = new CanvasSink(track)
    let first: ImageBitmap | null = null
    for (const part of [0.1, 0.35, 0.6]) {
      const got = await sink.getCanvas(start + Math.min(length * part, 20 * part))
      if (!got) continue
      const picture = await createImageBitmap(got.canvas)
      if (!isDark(picture)) {
        first?.close()
        return picture
      }
      if (first) picture.close()
      else first = picture
    }
    return first
  }).catch(() => null)
}
function isDark(picture: ImageBitmap) {
  const ctx = new OffscreenCanvas(16, 16).getContext('2d')!
  ctx.drawImage(picture, 0, 0, 16, 16)
  const { data } = ctx.getImageData(0, 0, 16, 16)
  let sum = 0
  for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2]
  return sum / (256 * 3) < 14
}

type Frame = { /** in the middle of the time it is shown */ at: number; canvas: HTMLCanvasElement | OffscreenCanvas }
const frameOf = ({ timestamp, duration, canvas }: { timestamp: number; duration: number; canvas: Frame['canvas'] }): Frame => ({ at: Math.round((timestamp + duration / 2) * 100) / 100, canvas })
const sinkOf = async (track: InputVideoTrack) => {
  const w = await track.getDisplayWidth(), h = await track.getDisplayHeight(), k = Math.min(1, SHORT_SIDE / Math.min(w, h))
  return new CanvasSink(track, { width: Math.round(w * k), height: Math.round(h * k), fit: 'fill' })
}
const toBlob = (canvas: Frame['canvas']) => ('convertToBlob' in canvas ? canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 }) : new Promise<Blob>((r, no) => canvas.toBlob((b) => (b ? r(b) : no(new Error('blob'))), 'image/jpeg', 0.9)))

/** The picture at that second, 720p. */
export async function pictureAt(source: VideoSource, at: number): Promise<Blob | null> {
  return withVideo(source, async (_, track) => {
    const got = (await track.canDecode()) && (await (await sinkOf(track)).getCanvas(at))
    return got ? toBlob(got.canvas) : null
  })
}

/** One picture every second (or `every` so many) and the last one, one after the other, without those that look like one before: `again` says which, counted from 0. `number`: which picture of the video is shown at a time. */
export async function eachSecond(source: VideoSource, look: (at: number, picture: Blob) => Promise<void>, onProgress: (part: number) => void, { every = 1, again }: { every?: number; again?: (at: number, like: number) => void } = {}): Promise<{ number: (at: number) => number; fps: number } | null> {
  return withVideo(source, async (input, track) => {
    if (!(await track.canDecode())) return null
    const start = await track.getFirstTimestamp(), end = await input.computeDuration()
    const times = Array.from({ length: Math.max(1, Math.ceil((end - start) / every)) }, (_, i) => start + i * every)
    if (end - 0.1 > times[times.length - 1] + 0.3) times.push(end - 0.1)
    const known: Uint8ClampedArray[] = []
    let done = 0
    for await (const got of (await sinkOf(track)).canvasesAtTimestamps(times)) {
      onProgress(done++ / times.length)
      if (!got) continue
      const tiny = tinyOf(got.canvas), like = known.findIndex((k) => nearlySame(k, tiny)), { at, canvas } = frameOf(got)
      if (like >= 0) {
        again?.(at, like)
        continue
      }
      known.push(tiny)
      await look(at, await toBlob(canvas))
    }
    const starts: number[] = []
    for await (const p of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) starts.push(p.timestamp)
    starts.sort((a, b) => a - b)
    return { number: (at) => Math.max(0, starts.findLastIndex((t) => t <= at)), fps: Math.round((starts.length / Math.max(0.1, end - start)) * 100) / 100 }
  })
}
const TINY = { w: 32, h: 32 }
function tinyOf(canvas: Frame['canvas']) {
  const ctx = new OffscreenCanvas(TINY.w, TINY.h).getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvas, 0, 0, TINY.w, TINY.h)
  return ctx.getImageData(0, 0, TINY.w, TINY.h).data
}
/** Nothing has moved: hardly any difference, nowhere. Somebody small coming into the picture is one. */
export function nearlySame(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let sum = 0
  for (let i = 0; i < a.length; i += 4) {
    const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3
    if (d > 18) return false
    sum += d
  }
  return sum / (a.length / 4) < 2.5
}

/** The small version. 'same': the file itself is good enough. null: this browser can't make it. */
export async function smallVideo(source: VideoSource, size: number): Promise<Blob | 'same' | null> {
  return withVideo(source, async (input, track) => {
    const [w, h, seconds, codec, audio, format] = [await track.getDisplayWidth(), await track.getDisplayHeight(), await input.computeDuration(), await track.getCodec(), await input.getPrimaryAudioTrack(), await input.getFormat()]
    const short = Math.min(w, h)
    const sound = audio && (await audio.getCodec())
    if (codec === 'avc' && (!audio || sound === 'aac') && /mp4|quicktime/i.test(format.mimeType) && short <= SHORT_SIDE * 1.1 && (size * 8) / Math.max(1, seconds) <= GOOD_BITRATE) return 'same'
    if (!(await track.canDecode())) return null
    const k = Math.min(1, SHORT_SIDE / short), even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2)
    const rate = (await track.computePacketStats(100)).averagePacketRate
    const target = new BufferTarget()
    const conversion = await Conversion.init({
      input,
      // what a player needs to know comes first: it can begin and jump at once
      output: new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
      tracks: 'primary',
      // turned upright; place and the like stay with the original
      video: { codec: 'avc', width: even(w), height: even(h), fit: 'fill', quality: new Quality({ bitrate: Math.round(BITRATE * Math.min(1, (even(w) * even(h)) / (1280 * 720))) }), ...(rate > 40 ? { frameRate: 30 } : {}), keyFrameInterval: WHOLE_EVERY, allowTransformationMetadata: false, forceTranscode: true },
      // taken over as it is where it is AAC already
      audio: { codec: 'aac' },
      tags: {},
      showWarnings: false,
    })
    // better on another device than without its sound
    if (!conversion.isValid || (audio && !conversion.utilizedTracks.some((t) => t.type === 'audio'))) return null
    await conversion.execute()
    return target.buffer && new Blob([target.buffer], { type: 'video/mp4' })
  })
}
