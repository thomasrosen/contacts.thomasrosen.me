import { drawable } from './mediaFile'
import { isPicture, type Media } from './media'
import { patchMedia } from './mediaStore'
import { mediaBlob } from './mediaPictures'
import { NO_PRINT } from './photoPrint'
import { printOfPicture } from './photoPrintOf'

/* Gives photos their fingerprint that have none: those added before there were any, or by the API. */

export const printOpen = (m: Media) => !m.props.dhash && isPicture(m)
/** So many smallest previews come in one request. */
export const PRINTS = 100
/** Of these; one that can't be drawn here is not tried again and again. */
export async function givePrints(list: Media[], by: string, failed: (id: string) => void) {
  await Promise.all(
    list.map(async (m) => {
      const blob = await mediaBlob(m, 64).catch(() => null), picture = blob && (await drawable(blob, ''))
      if (!picture) return failed(m.id)
      patchMedia(m.id, { by, props: { dhash: printOfPicture(picture) || NO_PRINT } })
      picture.close()
    }),
  )
}
