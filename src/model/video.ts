import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, Quality, UrlSource, type InputVideoTrack } from 'mediabunny'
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
