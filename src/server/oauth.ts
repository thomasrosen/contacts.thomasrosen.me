import type { Sql } from './ports'
import { TEXTS, type Key } from '../i18n'
import { bestOf } from '../i18n/locale'
import { hashOf } from '../model/apiKeys'
import { looksLikeKey } from './apiKeys'
import { DAY } from './backups'
import { randomText, toUrl64, type Signer } from './signed'

/*
 * Signing in for programs that can't be given an API key, such as Claude on the web and on the phone: they
 * send the person to a page of ours, where the key is entered once, and get tokens of their own for it
 * (OAuth 2.1 with PKCE, only what MCP asks for). A token is never worth more than the key behind it: when that is
 * switched off, changed or over, so are they.
 *
 * - a client registers itself (RFC 7591); nothing is stored for that, its id is what it sent, signed
 * - only known addresses are gone back to: a page that looks like ours must not collect codes for others
 */

const CODE_TIME = 5 * 60_000, ACCESS_TIME = 60 * 60_000
/** a client that never got the answer may ask with the old refresh token again */
const GRACE = 60_000
const BACK_TO = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']
/** ChatGPT makes one address per connector */
const BACK_TO_CHATGPT = /^https:\/\/chatgpt\.com\/connector\/oauth\/[\w-]+$|^https:\/\/chatgpt\.com\/connector_platform_oauth_redirect$/

export const MCP_PATH = '/mcp'
type Client = { name: string; back: string[]; at: number }
type Asked = { client: string; name: string; back: string; challenge: string; state: string }
type Access = { grant: string; until: number }
/** `n` counts how often it was renewed: only the last refresh token is good */
type Refresh = { grant: string; n: number }
type Grant = { id: string; key: string; client: string; n: number; changed: number; at: number }

const isLoopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
function mayGoBack(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 500 || !URL.canParse(uri)) return false
  const u = new URL(uri)
  return !u.hash && !u.username && !u.password && (BACK_TO.includes(uri) || BACK_TO_CHATGPT.test(uri) || isLoopback(u))
}
/** A program on the person's computer takes any free port. */
const sameBack = (known: string, uri: string) => {
  if (known === uri) return true
  const a = new URL(known), b = new URL(uri)
  return isLoopback(a) && isLoopback(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const refuse = (error: string, about: string, status = 400) => json({ error, error_description: about }, status)

export type OAuthHost = {
  sql: Sql
  signer: Signer
  /** whether this key may be used now */
  valid: (hash: string) => Promise<boolean>
  blocked: (ip: string) => boolean
  failed: (ip: string) => void
}

export class OAuth {
  private host: OAuthHost
  constructor(host: OAuthHost) {
    this.host = host
    host.sql.exec(`CREATE TABLE IF NOT EXISTS oauth_codes (hash TEXT PRIMARY KEY, data TEXT NOT NULL, until INTEGER NOT NULL)`)
    host.sql.exec(`CREATE TABLE IF NOT EXISTS oauth_grants (id TEXT PRIMARY KEY, key TEXT NOT NULL, client TEXT NOT NULL, n INTEGER NOT NULL, changed INTEGER NOT NULL, at INTEGER NOT NULL)`)
  }

  /** The hash of the key behind an access token. */
  async keyOf(token: string): Promise<string | undefined> {
    const a = await this.host.signer.read<Access>('access', token)
    if (!a || a.until < Date.now()) return undefined
    return this.host.sql.exec<{ key: string }>('SELECT key FROM oauth_grants WHERE id = ?', a.grant).toArray()[0]?.key
  }

  async request(request: Request, path: string, ip: string): Promise<Response | undefined> {
    const origin = new URL(request.url).origin, { method } = request
    if (path === '/.well-known/oauth-protected-resource' || path === `/.well-known/oauth-protected-resource${MCP_PATH}`) return json({ resource: origin + MCP_PATH, authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'Contacts' })
    if (path === '/.well-known/oauth-authorization-server')
      return json({
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        revocation_endpoint: `${origin}/oauth/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
        authorization_response_iss_parameter_supported: true,
      })
    if (path === '/oauth/register' && method === 'POST') return this.register(request)
    if (path === '/oauth/authorize' && (method === 'GET' || method === 'POST')) return this.authorize(request, ip)
    if (path === '/oauth/token' && method === 'POST') return this.token(request)
    if (path === '/oauth/revoke' && method === 'POST') return this.revoke(request)
    return undefined
  }

  private async register(request: Request) {
    const body = await small(request)
    let c: { client_name?: unknown; redirect_uris?: unknown }
    try {
      c = JSON.parse(body ?? '') as typeof c
    } catch {
      return refuse('invalid_client_metadata', 'Not JSON')
    }
    const back = Array.isArray(c?.redirect_uris) ? c.redirect_uris.slice(0, 5) : []
    if (!back.length || !back.every(mayGoBack)) return refuse('invalid_redirect_uri', 'Only Claude, ChatGPT and programs on this computer (localhost) can sign in here')
    const name = typeof c.client_name === 'string' ? c.client_name.replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 60) : ''
    const client: Client = { name, back, at: Date.now() }
    return json({ client_id: await this.host.signer.sign('client', client), client_id_issued_at: Math.floor(client.at / 1000), client_name: name, redirect_uris: back, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }, 201)
  }

  private async authorize(request: Request, ip: string) {
    const url = new URL(request.url), q = url.searchParams, say = sayer(request)
    const client = await this.host.signer.read<Client>('client', q.get('client_id') ?? ''), back = q.get('redirect_uri') ?? ''
    // until these are right nobody is sent anywhere
    if (!client || !mayGoBack(back) || !client.back.some((b) => sameBack(b, back))) return page(say, `<p>${esc(say('oauth.wrong-link'))}</p>`, 400)
    const asked: Asked = { client: q.get('client_id')!, name: client.name, back, challenge: q.get('code_challenge') ?? '', state: q.get('state') ?? '' }
    const goBack = (answer: Record<string, string>) => {
      const to = new URL(back)
      for (const [k, v] of Object.entries({ ...answer, iss: url.origin, ...(asked.state ? { state: asked.state } : {}) })) to.searchParams.set(k, v)
      return new Response(null, { status: 303, headers: { location: to.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })
    }
    if (q.get('response_type') !== 'code') return goBack({ error: 'unsupported_response_type' })
    if (q.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(asked.challenge)) return goBack({ error: 'invalid_request', error_description: 'PKCE with S256 is required' })
    if (q.has('resource') && !isResource(q.get('resource')!, url.origin)) return goBack({ error: 'invalid_target' })

    let wrong = ''
    if (request.method === 'POST') {
      // only our own page may send it
      if (request.headers.get('origin') !== url.origin && request.headers.get('sec-fetch-site') !== 'same-origin') return page(say, `<p>${esc(say('oauth.wrong-link'))}</p>`, 403)
      if (this.host.blocked(ip)) wrong = say('oauth.too-often')
      else {
        const form = new URLSearchParams((await small(request)) ?? '')
        if (form.has('no')) return goBack({ error: 'access_denied' })
        const secret = form.get('key')?.trim() ?? '', hash = looksLikeKey(secret) ? await hashOf(secret) : ''
        if (hash && (await this.host.valid(hash))) {
          const code = randomText()
          this.host.sql.exec('DELETE FROM oauth_codes WHERE until < ?', Date.now())
          this.host.sql.exec('INSERT INTO oauth_codes (hash, data, until) VALUES (?, ?, ?)', await hashOf(code), JSON.stringify({ ...asked, key: hash }), Date.now() + CODE_TIME)
          return goBack({ code })
        }
        this.host.failed(ip)
        wrong = say('oauth.wrong-key')
      }
    }
    const to = new URL(back), where = isLoopback(to) ? say('oauth.this-computer') : to.hostname
    return page(
      say,
      `<p>${esc(say('oauth.about')).replace('{who}', `<b>${esc(client.name || where)}</b>`).replace('{where}', `<b>${esc(where)}</b>`)}</p>
<form method="post" action="${esc(url.pathname + url.search)}">
<label for="key">${esc(say('oauth.key'))}</label>
<input id="key" name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required autofocus>
${wrong ? `<p class="wrong" role="alert">${esc(wrong)}</p>` : ''}
<button>${esc(say('oauth.allow'))}</button>
<button name="no" value="1" class="no" formnovalidate>${esc(say('common.cancel'))}</button>
</form>
<p class="small">${esc(say('oauth.where-key'))}</p>`,
      wrong ? 401 : 200,
      // the browser follows the way back only to where the form may go
      `'self' ${to.origin}`,
    )
  }

  private async token(request: Request) {
    const form = new URLSearchParams((await small(request)) ?? ''), { sql } = this.host, now = Date.now()
    const client = form.get('client_id') ?? ''
    const no = (about: string) => refuse('invalid_grant', about)
    if (form.has('resource') && !isResource(form.get('resource')!, new URL(request.url).origin)) return refuse('invalid_target', 'Unknown resource')
    if (form.get('grant_type') === 'authorization_code') {
      const hash = await hashOf(form.get('code') ?? '')
      const row = sql.exec<{ data: string; until: number }>('SELECT data, until FROM oauth_codes WHERE hash = ?', hash).toArray()[0]
      // works once, whatever comes of it
      sql.exec('DELETE FROM oauth_codes WHERE hash = ?', hash)
      if (!row || row.until < now) return no('The code is not valid any more')
      const asked = JSON.parse(row.data) as Asked & { key: string }
      const verifier = form.get('code_verifier') ?? ''
      const challenge = toUrl64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
      if (asked.client !== client || asked.back !== form.get('redirect_uri') || verifier.length < 43 || challenge !== asked.challenge) return no('The code belongs to another request')
      if (!(await this.host.valid(asked.key))) return no('The API key is not valid any more')
      const id = crypto.randomUUID()
      sql.exec('DELETE FROM oauth_grants WHERE at < ?', now - 100 * DAY)
      sql.exec('INSERT INTO oauth_grants (id, key, client, n, changed, at) VALUES (?, ?, ?, 0, ?, ?)', id, asked.key, await hashOf(client), now, now)
      return this.tokens(id, 0)
    }
    if (form.get('grant_type') === 'refresh_token') {
      const t = await this.host.signer.read<Refresh>('refresh', form.get('refresh_token') ?? '')
      const g = t && sql.exec<Grant>('SELECT * FROM oauth_grants WHERE id = ?', t.grant).toArray()[0]
      if (!g || g.client !== (await hashOf(client))) return no('The refresh token is not valid')
      if (t.n !== g.n) {
        // the answer did not arrive, or two asked at once: the same one again
        if (t.n === g.n - 1 && now - g.changed < GRACE) return this.tokens(g.id, g.n)
        // an old one, long after: somebody copied it, so nobody gets in with it any more
        sql.exec('DELETE FROM oauth_grants WHERE id = ?', g.id)
        return no('The refresh token was used already')
      }
      if (!(await this.host.valid(g.key))) return no('The API key is not valid any more')
      sql.exec('UPDATE oauth_grants SET n = n + 1, changed = ? WHERE id = ? AND n = ?', now, g.id, g.n)
      return this.tokens(g.id, g.n + 1)
    }
    return refuse('unsupported_grant_type', 'Only authorization_code and refresh_token')
  }
  private async tokens(grant: string, n: number) {
    return json({ access_token: await this.host.signer.sign('access', { grant, until: Date.now() + ACCESS_TIME } satisfies Access), token_type: 'Bearer', expires_in: ACCESS_TIME / 1000, refresh_token: await this.host.signer.sign('refresh', { grant, n } satisfies Refresh) })
  }

  private async revoke(request: Request) {
    const form = new URLSearchParams((await small(request)) ?? ''), token = form.get('token') ?? ''
    const t = (await this.host.signer.read<Access>('access', token)) ?? (await this.host.signer.read<Refresh>('refresh', token))
    if (t) this.host.sql.exec('DELETE FROM oauth_grants WHERE id = ?', t.grant)
    return new Response(null, { status: 200 })
  }
}

const isResource = (r: string, origin: string) => r === origin + MCP_PATH || r === origin || r === `${origin}/`
/** Nothing here is ever long. */
async function small(request: Request): Promise<string | undefined> {
  if (Number(request.headers.get('content-length') ?? 0) > 20_000) return undefined
  const text = await request.text()
  return text.length > 20_000 ? undefined : text
}

// ---------------------------------------------------------------- the page

type Say = ((key: Key) => string) & { lang: string }
function sayer(request: Request): Say {
  const wanted = (request.headers.get('accept-language') ?? '').split(',').map((x) => x.split(';')[0].trim()).filter(Boolean)
  const lang = bestOf([...wanted, 'en-GB'], ['de-DE', 'en-GB']) ?? 'en-GB'
  return Object.assign((key: Key) => String(TEXTS[key][lang]), { lang })
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const STYLE = `:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:1rem;font:1rem/1.45 -apple-system,system-ui,sans-serif;background:light-dark(#f2f2f7,#000);color:light-dark(#111,#f5f5f7)}main{width:100%;max-width:24rem;padding:1.5rem;border-radius:1.25rem;background:light-dark(#fff,#1c1c1e)}h1{margin:0 0 .5rem;font-size:1.25rem}p{margin:0 0 1rem}label{display:block;margin-bottom:.25rem;font-weight:500}input{width:100%;padding:.75rem;border:1px solid light-dark(#d1d1d6,#3a3a3c);border-radius:.75rem;background:transparent;color:inherit;font:inherit;margin-bottom:1rem}button{width:100%;padding:.75rem;border:0;border-radius:.75rem;background:light-dark(#111,#f5f5f7);color:light-dark(#fff,#111);font:inherit;font-weight:500;cursor:pointer}button.no{background:none;color:inherit;margin:.25rem 0 .75rem}.wrong{color:light-dark(#c4001a,#ff6961)}.small{margin:0;font-size:.875rem;color:light-dark(#6b6b70,#98989f)}`

async function page(say: Say, body: string, status = 200, formTo = `'none'`) {
  const style = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(STYLE)))))
  return new Response(`<!doctype html><html lang="${say.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(say('oauth.title'))}</title><style>${STYLE}</style></head><body><main><h1>${esc(say('oauth.title'))}</h1>${body}</main></body></html>`, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': `default-src 'none'; style-src 'sha256-${style}'; form-action ${formTo}; frame-ancestors 'none'; base-uri 'none'`,
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      // the address holds nothing secret, but nobody else needs it
      'referrer-policy': 'same-origin',
    },
  })
}
