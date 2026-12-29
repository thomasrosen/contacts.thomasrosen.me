import { H, printOf, W } from './photoPrint'

/** The fingerprint of a picture, as this browser draws it. */
export function printOfPicture(picture: ImageBitmap): string {
  const ctx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!
  // halved until it is small enough: drawn in one go only a few of its pixels would count
  let from: ImageBitmap | OffscreenCanvas = picture, w = picture.width, h = picture.height
  while (w > W * 2 || h > H * 2) {
    w = Math.max(W, Math.ceil(w / 2))
    h = Math.max(H, Math.ceil(h / 2))
    const half = new OffscreenCanvas(w, h)
    half.getContext('2d')!.drawImage(from, 0, 0, w, h)
    from = half
  }
  ctx.drawImage(from, 0, 0, W, H)
  return printOf(ctx.getImageData(0, 0, W, H).data)
}
