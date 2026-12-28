import decodeJpeg, { init as initJpegDecoder } from '@jsquash/jpeg/decode'
import encodeJpeg, { init as initJpegEncoder } from '@jsquash/jpeg/encode'
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode'
import jpegDecoder from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'
import jpegEncoder from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'
import webpDecoder from '@jsquash/webp/codec/dec/webp_dec.wasm'
import { cutPixels, type Pixels } from '../src/server/pixels'
import type { MediaHost } from '../src/server/media'

/*
 * A profile picture cut out by an action (API, MCP), where no browser does it. The previews it is
 * cut from are WebP or JPEG. A Worker may not compile WebAssembly itself: it gets it ready made.
 */

let ready: Promise<unknown> | null = null
export const cut: MediaHost['cut'] = async (picture, square, turn) => {
  await (ready ??= Promise.all([initJpegDecoder(jpegDecoder), initJpegEncoder(jpegEncoder), initWebp(webpDecoder)]))
  const jpeg = picture[0] === 0xff && picture[1] === 0xd8, webp = String.fromCharCode(...picture.subarray(8, 12)) === 'WEBP'
  if (!jpeg && !webp) throw new Error('this kind of picture has to be cut in the app')
  const data = picture.slice().buffer as ArrayBuffer
  const pixels = (jpeg ? await decodeJpeg(data) : await decodeWebp(data)) as Pixels
  const out = cutPixels(pixels, square(pixels.width, pixels.height), turn)
  // what is see-through would turn black
  for (let i = 0; i < out.data.length; i += 4) for (let k = 0, a = out.data[i + 3] / 255; k < 3; k++) out.data[i + k] = out.data[i + k] * a + 255 * (1 - a)
  return new Uint8Array(await encodeJpeg(out as Parameters<typeof encodeJpeg>[0], { quality: 76 }))
}
