import wasm from 'libheif-js/libheif-wasm/libheif.wasm?url'

/*
 * Decodes HEIC, the photos of an iPhone, beside the page (heic.ts asks for it): only Safari can do
 * it itself. libheif is loaded when the first one is met.
 */

export type HeicJob = { n: number; file: Blob }
export type HeicAnswer = { n: number; bitmap: ImageBitmap | null }

let loading: ReturnType<typeof load> | null = null
async function load() {
  const [{ default: libheif }, wasmBinary] = await Promise.all([import('libheif-js/libheif-wasm/libheif.js'), fetch(wasm).then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`libheif ${res.status}`))))])
  // the same one for all: it frees the file before when it gets the next
  return new (libheif({ wasmBinary }).HeifDecoder)()
}

/** iPhones take their pictures in more colours than usual and say so by the name of a profile. */
function isWide(file: Uint8Array) {
  return new TextDecoder('latin1').decode(file.subarray(0, 60_000)).split('\0').join('').includes('Display P3')
}

async function decode(file: Blob): Promise<ImageBitmap | null> {
  const decoder = await (loading ??= load()), data = new Uint8Array(await file.arrayBuffer())
  const images = decoder.decode(data), picture = images.find((x) => x.is_primary()) ?? images[0]
  if (!picture) return null
  try {
    const width = picture.get_width(), height = picture.get_height(), pixels = new Uint8ClampedArray(width * height * 4)
    const drawn = await new Promise((resolve) => picture.display({ data: pixels, width, height }, resolve))
    return drawn ? await createImageBitmap(new ImageData(pixels, width, height, { colorSpace: isWide(data) ? 'display-p3' : 'srgb' })) : null
  } finally {
    for (const x of images) x.free()
  }
}

// one after the other: each takes 50 MB and more
let line: Promise<unknown> = Promise.resolve()
self.onmessage = ({ data: { n, file } }: MessageEvent<HeicJob>) => {
  line = line.then(async () => {
    const bitmap = await decode(file).catch((err) => {
      console.error('heic', err)
      loading = null
      return null
    })
    const answer: HeicAnswer = { n, bitmap }
    self.postMessage(answer, { transfer: bitmap ? [bitmap] : [] })
  })
}
