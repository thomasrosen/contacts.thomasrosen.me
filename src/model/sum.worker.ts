import { sumOf } from './sum'

/** The checksum of one file (sumWork.ts). */
onmessage = ({ data }: MessageEvent<Blob>) => void sumOf(data).then((sum) => postMessage({ sum }), (err) => postMessage({ error: String(err) }))
