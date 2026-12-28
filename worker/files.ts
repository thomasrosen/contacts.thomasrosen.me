import { WrongFile, type FileStore } from '../src/server/ports'

/** The files of the library in an R2 bucket. */
export function r2Files(bucket: R2Bucket): FileStore {
  /** R2 wants to know how much comes. */
  const fixed = async <T>(body: ReadableStream, length: number, store: (body: ReadableStream) => Promise<T>) => {
    const { readable, writable } = new FixedLengthStream(length)
    return (await Promise.all([store(readable), body.pipeTo(writable)]))[0]
  }
  return {
    async get(key, range) {
      const file = await bucket.get(key, range && { range })
      return file && { size: file.size, type: file.httpMetadata?.contentType, etag: file.httpEtag, body: file.body, arrayBuffer: () => file.arrayBuffer() }
    },
    async put(key, data, type) {
      await bucket.put(key, data, type ? { httpMetadata: { contentType: type } } : undefined)
    },
    async receive(key, body, length, type, sha256) {
      try {
        return await fixed(body, length, (b) => bucket.put(key, b, { httpMetadata: { contentType: type }, sha256 }))
      } catch (err) {
        throw sha256 && /checksum|sha-?256/i.test(String(err)) ? new WrongFile(String(err)) : err
      }
    },
    delete: (keys) => bucket.delete(keys),
    async list(prefix) {
      const keys: string[] = []
      for (let cursor: string | undefined; ; ) {
        const page = await bucket.list({ prefix, cursor })
        keys.push(...page.objects.map((o) => o.key))
        if (!page.truncated) return keys
        cursor = page.cursor
      }
    },
    startParts: async (key, type) => (await bucket.createMultipartUpload(key, { httpMetadata: { contentType: type } })).uploadId,
    putPart: (key, upload, n, body, length) => fixed(body, length, (b) => bucket.resumeMultipartUpload(key, upload).uploadPart(n, b)),
    endParts: (key, upload, parts) => bucket.resumeMultipartUpload(key, upload).complete(parts),
  }
}
