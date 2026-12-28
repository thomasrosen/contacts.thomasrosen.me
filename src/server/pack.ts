/*
 * Many small files in one answer: the smallest previews of a hundred pictures at once.
 * First how long the list is (4 bytes), then the list as JSON, then all files one after the other.
 */

export type Packed = { id: string; type: string; data: Uint8Array<ArrayBuffer> }

export function pack(files: Packed[]): Uint8Array<ArrayBuffer> {
  const list = new TextEncoder().encode(JSON.stringify(files.map((f) => [f.id, f.type, f.data.byteLength])))
  const out = new Uint8Array(4 + list.byteLength + files.reduce((n, f) => n + f.data.byteLength, 0))
  new DataView(out.buffer).setUint32(0, list.byteLength)
  out.set(list, 4)
  let at = 4 + list.byteLength
  for (const { data } of files) {
    out.set(data, at)
    at += data.byteLength
  }
  return out
}

export function unpack(all: ArrayBuffer): Packed[] {
  const length = new DataView(all).getUint32(0)
  let at = 4 + length
  return (JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, length))) as [string, string, number][]).map(([id, type, size]) => {
    const data = new Uint8Array(all.slice(at, at + size))
    at += size
    return { id, type, data }
  })
}
