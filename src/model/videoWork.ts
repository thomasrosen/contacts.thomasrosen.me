import type * as video from './video'
import type { VideoJob, VideoNews } from './video.worker'

/*
 * What has to be done with a video (video.ts), beside the page. Unpacking one keeps a processor
 * busy for minutes and fills a gigabyte and more. In a worker the page stays usable meanwhile, and
 * the memory is given back at once: each job gets a worker of its own, which ends with it.
 */

type Each = { look: (at: number, picture: Blob) => Promise<void>; onProgress: (part: number) => void; again?: (at: number, like: number) => void }

function work<T>(job: VideoJob, each?: Each): Promise<T> {
  const w = new Worker(new URL('./video.worker.ts', import.meta.url), { type: 'module' })
  // an address without a server in it would be looked for beside the worker
  const source = typeof job.source === 'string' ? new URL(job.source, location.href).href : job.source
  return new Promise<T>((resolve, reject) => {
    w.onmessage = ({ data }: MessageEvent<VideoNews>) => {
      if (data.t === 'done') resolve(data.result as T)
      else if (data.t === 'failed') reject(new Error(data.error))
      else if (data.t === 'part') each?.onProgress(data.part)
      else if (data.t === 'again') each?.again?.(data.at, data.like)
      else each?.look(data.at, data.picture).then(() => w.postMessage('next'), reject)
    }
    w.onerror = (e) => reject(new Error(e.message || 'video worker'))
    w.postMessage({ ...job, source })
  }).finally(() => w.terminate())
}

export const readVideo: typeof video.readVideo = (source) => work<Awaited<ReturnType<typeof video.readVideo>>>({ want: 'read', source }).catch(() => null)
export const videoPicture: typeof video.videoPicture = (source) => work<ImageBitmap | null>({ want: 'picture', source }).catch(() => null)
export const smallVideo: typeof video.smallVideo = (source, size) => work({ want: 'small', source, size })
export const pictureAt: typeof video.pictureAt = (source, at) => work({ want: 'at', source, at })
export const soundAt: typeof video.soundAt = (source, count) => work({ want: 'sound', source, count })
export const eachSecond: typeof video.eachSecond = (source, look, onProgress, { every, again } = {}) => work({ want: 'each', source, every }, { look, onProgress, again })
