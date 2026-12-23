/** The files in a ZIP whose name ends in `suffix`, as text. Enough for exports: no encryption, no ZIP64. */
export async function unzipText(file: Blob, suffix: string): Promise<{ name: string; text: string }[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(bytes.buffer)
  // the directory is at the end, found by the record after it (22 bytes and a comment)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip')
  const out: { name: string; text: string }[] = []
  let at = view.getUint32(end + 16, true)
  for (let n = view.getUint16(end + 10, true); n > 0 && view.getUint32(at, true) === 0x02014b50; n--) {
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (!name.toLowerCase().endsWith(suffix) || (method !== 0 && method !== 8)) continue
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = new Blob([bytes.subarray(start, start + size)])
    const text = await new Response(method === 8 ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data).text()
    out.push({ name, text })
  }
  return out
}
