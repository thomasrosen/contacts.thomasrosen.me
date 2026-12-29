import { eachSecond, pictureAt, readVideo, smallVideo, soundAt, videoPicture, type VideoSource } from './video'

/* Everything that unpacks a video, beside the page (videoWork.ts starts one of these for each job). */

export type VideoJob = { source: VideoSource } & ({ want: 'read' } | { want: 'picture' } | { want: 'each'; every?: number } | { want: 'small'; size: number } | { want: 'at'; at: number } | { want: 'sound'; count: number })
export type VideoNews =
  | { t: 'done'; result: unknown }
  | { t: 'failed'; error: string }
  /** goes on when the page says so: else the pictures would pile up */
  | { t: 'look'; at: number; picture: Blob }
  /** looks like the picture `like` */
  | { t: 'again'; at: number; like: number }
  | { t: 'part'; part: number }

const say = (news: VideoNews, transfer: Transferable[] = []) => self.postMessage(news, { transfer })
/** the page has looked at the picture */
let looked: (() => void) | undefined

async function run(job: VideoJob) {
  const { source } = job
  if (job.want === 'read') return readVideo(source)
  if (job.want === 'picture') return videoPicture(source)
  if (job.want === 'small') return smallVideo(source, job.size)
  if (job.want === 'at') return pictureAt(source, job.at)
  if (job.want === 'sound') return soundAt(source, job.count)
  return eachSecond(
    source,
    (at, picture) =>
      new Promise((next) => {
        looked = next
        say({ t: 'look', at, picture })
      }),
    (part) => say({ t: 'part', part }),
    { every: job.every, again: (at, like) => say({ t: 'again', at, like }) },
  )
}

self.onmessage = ({ data }: MessageEvent<VideoJob | 'next'>) => {
  if (data === 'next') return looked?.()
  run(data).then(
    (result) => say({ t: 'done', result }, result instanceof ImageBitmap ? [result] : []),
    (err) => say({ t: 'failed', error: String(err) }),
  )
}
