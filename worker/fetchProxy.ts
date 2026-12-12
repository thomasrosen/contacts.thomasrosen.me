/**
 * Test endpoint: fetch a LinkedIn/Instagram page server-side (no CORS) and report what comes back.
 *
 *   GET /api/fetch?url=<profile url>[&ua=chrome|facebook|google|plain|all][&raw=1]
 *
 * Only LinkedIn and Instagram hosts are allowed, so this is not an open proxy. Same access key as the app.
 * `raw=1` returns the HTML of one fetch as text; otherwise JSON with status, final URL, meta tags,
 * JSON-LD and the start of the HTML for each user agent.
 */

const ALLOWED_HOSTS = ['linkedin.com', 'instagram.com']

const USER_AGENTS: Record<string, string> = {
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  facebook: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  google: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  plain: 'contacts.thomasrosen.me link preview',
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))

/** og:*, twitter:*, description and <title> from raw HTML. */
export function extractMeta(html: string) {
  const meta: Record<string, string> = {}
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]
    const value = tag.match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i)
    if (!key || !value) continue
    if (/^(og:|twitter:|description$|profile:)/i.test(key)) meta[key] ??= decode(value[1] ?? value[2] ?? '')
  }
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]
  if (title) meta.title = decode(title.trim())
  const jsonLd: unknown[] = []
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      jsonLd.push(JSON.parse(m[1]))
    } catch {
      jsonLd.push({ unparsable: m[1].slice(0, 500) })
    }
  }
  return { meta, jsonLd }
}

function allowed(target: URL) {
  return target.protocol === 'https:' && ALLOWED_HOSTS.some((h) => target.hostname === h || target.hostname.endsWith(`.${h}`))
}

async function fetchOnce(target: URL, ua: string) {
  const started = Date.now()
  const res = await fetch(target.toString(), {
    headers: {
      'user-agent': USER_AGENTS[ua],
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'de-DE,de;q=0.9,en;q=0.8',
    },
    redirect: 'follow',
  })
  const html = await res.text()
  return { res, html, ms: Date.now() - started }
}

export async function handleFetchProxy(url: URL): Promise<Response> {
  const raw = url.searchParams.get('url')
  if (!raw) return json({ error: 'missing ?url=' }, 400)
  let target: URL
  try {
    target = new URL(raw.startsWith('http') ? raw : `https://${raw}`)
  } catch {
    return json({ error: 'invalid url' }, 400)
  }
  if (!allowed(target)) return json({ error: `only ${ALLOWED_HOSTS.join(', ')} allowed` }, 400)

  const uaParam = url.searchParams.get('ua') ?? 'all'
  const uas = uaParam === 'all' ? Object.keys(USER_AGENTS) : [uaParam]
  if (uas.some((u) => !USER_AGENTS[u])) return json({ error: `ua must be one of all, ${Object.keys(USER_AGENTS).join(', ')}` }, 400)

  if (url.searchParams.get('raw') === '1') {
    const { res, html } = await fetchOnce(target, uas[0])
    return new Response(html, {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'x-upstream-status': String(res.status), 'x-upstream-url': res.url },
    })
  }

  const results = await Promise.all(
    uas.map(async (ua) => {
      try {
        const { res, html, ms } = await fetchOnce(target, ua)
        return {
          ua,
          status: res.status,
          finalUrl: res.url,
          redirected: res.redirected,
          ms,
          bytes: html.length,
          ...extractMeta(html),
          htmlStart: html.slice(0, 1500),
        }
      } catch (e) {
        return { ua, error: String(e) }
      }
    }),
  )
  return json({ url: target.toString(), fetchedAt: new Date().toISOString(), results })
}
