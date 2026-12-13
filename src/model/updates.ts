import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'

/**
 * A list of Yjs updates in one file: used for backups and downloads of big address books, which
 * the server can't merge into one update (that would need the whole document in memory).
 * Format: the bytes of MAGIC, then the number of updates, then each update (lib0 varint-prefixed).
 * Applying all updates in order gives the document. A plain Yjs update never starts with MAGIC.
 */
const MAGIC = new TextEncoder().encode('YCHUNKS1')

export function encodeUpdates(updates: Uint8Array[]) {
  const e = encoding.createEncoder()
  encoding.writeUint8Array(e, MAGIC)
  encoding.writeVarUint(e, updates.length)
  for (const u of updates) encoding.writeVarUint8Array(e, u)
  return encoding.toUint8Array(e)
}

/** The updates in a file: a list (encodeUpdates) or a single plain Yjs update. */
export function decodeUpdates(data: Uint8Array): Uint8Array[] {
  if (data.length < MAGIC.length || MAGIC.some((b, i) => data[i] !== b)) return [data]
  const d = decoding.createDecoder(data.subarray(MAGIC.length))
  const n = decoding.readVarUint(d)
  const out: Uint8Array[] = []
  for (let i = 0; i < n; i++) out.push(decoding.readVarUint8Array(d))
  return out
}
