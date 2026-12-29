import { createHash, createHmac } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import type { Range, StoredFile } from '../server/ports'

/*
 * Originals in a bucket at Cloudflare R2 instead of on this computer's disk (`files: r2`). It is asked the
 * way of Amazon S3, so another storage that speaks it works, too (`endpoint`).
 *
 * Everything is below a name of this server's own (`contacts/<id>/`): in a bucket somebody else uses, too,
 * nothing else is ever read, changed or deleted.
 */

export type R2 = { account: string; bucket: string; /** of an API token for R2 */ key: string; secret: string; /** where, if not at Cloudflare */ endpoint?: string }
/** the most one request may bring */
export const MOST = 4_900_000_000
const EMPTY = createHash('sha256').digest('hex')
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest()
const coded = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

export class Bucket {
  private r2: R2
  private base: URL
  private own: string
  constructor(r2: R2, server: string) {
    this.r2 = r2
    this.base = new URL(r2.endpoint || `https://${r2.account}.r2.cloudflarestorage.com`)
    this.own = `contacts/${server}`
  }

  /** `sum`: SHA-256 of what is sent. The bucket refuses anything else. */
  private async ask(method: string, name: string, { headers = {}, body, sum = EMPTY }: { headers?: Record<string, string>; body?: BodyInit; sum?: string } = {}) {
    const { bucket, key, secret } = this.r2, path = `/${[bucket, ...this.own.split('/'), ...name.split('/')].map(coded).join('/')}`
    const now = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), day = now.slice(0, 8), scope = `${day}/auto/s3/aws4_request`
    const signed: Record<string, string> = { host: this.base.host, 'x-amz-content-sha256': sum, 'x-amz-date': now }, names = Object.keys(signed).sort()
    const asked = [method, path, '', ...names.map((n) => `${n}:${signed[n]}`), '', names.join(';'), sum].join('\n')
    const text = ['AWS4-HMAC-SHA256', now, scope, createHash('sha256').update(asked).digest('hex')].join('\n')
    const sig = createHmac('sha256', [day, 'auto', 's3', 'aws4_request'].reduce<string | Buffer>((k, part) => hmac(k, part), `AWS4${secret}`)).update(text).digest('hex')
    const { host: _, ...sent } = signed
    return fetch(this.base.origin + path, { method, body, ...(body ? { duplex: 'half' } : {}), headers: { ...headers, ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` } } as RequestInit)
  }
  private bad = async (res: Response, what: string) => new Error(`R2 ${what}: ${res.status} ${/<Code>(.*?)<\/Code>/.exec(await res.text().catch(() => ''))?.[1] ?? ''}`)

  async put(name: string, path: string, size: number, sum: string) {
    const res = await this.ask('PUT', name, { sum, headers: { 'content-length': String(size) }, body: size ? (Readable.toWeb(createReadStream(path)) as unknown as ReadableStream) : undefined })
    if (!res.ok) throw await this.bad(res, 'put')
  }
  async get(name: string, range?: Range): Promise<StoredFile | null> {
    const want = range && ('suffix' in range ? `bytes=-${range.suffix}` : `bytes=${range.offset}-${range.length ? range.offset + range.length - 1 : ''}`)
    const res = await this.ask('GET', name, { headers: want ? { range: want } : {} })
    if (res.status === 404) return null
    if (!res.ok) throw await this.bad(res, 'get')
    const size = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1] ?? res.headers.get('content-length') ?? 0)
    return { size, etag: res.headers.get('etag') ?? `"${size}"`, body: res.body ?? new Blob([]).stream(), arrayBuffer: () => res.arrayBuffer() }
  }
  async delete(name: string) {
    const res = await this.ask('DELETE', name)
    if (!res.ok && res.status !== 404) throw await this.bad(res, 'delete')
  }
  /** Whether it can be written, read and tidied up: with a small file of its own. */
  async check() {
    const text = 'Contacts', sum = createHash('sha256').update(text).digest('hex')
    const res = await this.ask('PUT', 'check', { body: text, sum })
    if (!res.ok) throw await this.bad(res, 'check')
    if (new TextDecoder().decode(await (await this.get('check'))?.arrayBuffer()) !== text) throw new Error('R2 check')
    await this.delete('check')
  }
}
