import { tr } from '@/i18n'
import { extractSharpFrames, isVideoFile, type Pose } from 'splat.js'

export const isVideo = isVideoFile

const STAGES = { scan: tr('scene.view-video'), capture: tr('scene.capture'), track: tr('scene.track') }

/**
 * The sharpest pictures of a video, taken wherever the camera has moved on a little, and where the
 * camera was then. At most `most`; a long video then gets fewer per second.
 */
export async function picturesOf(video: File, most: number, onProgress: (text: string) => void): Promise<{ file: File; pose?: Pose; lens?: number }[]> {
  const name = video.name.replace(/\.\w+$/, '')
  const { frames } = await extractSharpFrames(video, {
    track: true,
    maxFrames: most,
    onProgress: ({ stage, done, total }) => onProgress(`${STAGES[stage]}, ${Math.round((100 * done) / (total || 1))} %`),
    log: (m) => console.info('[3d]', m),
  })
  return frames.map(({ source, pose, exif }, i) => ({ file: new File([source], `${name} ${String(i + 1).padStart(4, '0')}.jpg`, { type: 'image/jpeg' }), pose, lens: exif?.f35 }))
}
