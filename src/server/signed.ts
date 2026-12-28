/* Small things that are signed by the server, so that it does not have to remember them. */

const enc = new TextEncoder(), dec = new TextDecoder()
export const toUrl64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
export const fromUrl64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
export const randomText = (bytes = 32) => toUrl64(crypto.getRandomValues(new Uint8Array(bytes)))

/** `use` keeps what was signed for one thing from passing for another. */
export class Signer {
  private key: Promise<CryptoKey>
  constructor(secret: string) {
    this.key = crypto.subtle.importKey('raw', fromUrl64(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  }
  async sign(use: string, data: unknown): Promise<string> {
    const body = toUrl64(enc.encode(JSON.stringify(data)))
    return `${body}.${toUrl64(new Uint8Array(await crypto.subtle.sign('HMAC', await this.key, enc.encode(`${use}|${body}`))))}`
  }
  async read<T>(use: string, text: string): Promise<T | undefined> {
    const [body, mac, more] = text.split('.')
    if (!body || !mac || more !== undefined) return undefined
    try {
      return (await crypto.subtle.verify('HMAC', await this.key, fromUrl64(mac), enc.encode(`${use}|${body}`))) ? (JSON.parse(dec.decode(fromUrl64(body))) as T) : undefined
    } catch {
      return undefined
    }
  }
}
