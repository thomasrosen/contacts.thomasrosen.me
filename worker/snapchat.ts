/**
 * Snapchat profile photo: GET /api/snapchat-photo?user=<username>
 *
 * Public Snapchat profiles (snapchat.com/@name) carry the profile picture in their HTML
 * (`profilePictureUrl`, also the JSON-LD `image`) and need no login. The image CDN sends no CORS
 * headers, so the worker fetches the page, picks the picture and returns the image itself.
 * The CDN URL ends in `_RS0,<size>_FMjpeg`; the size is raised to 512 px.
 */

const USERNAME = /^[a-z0-9][a-z0-9._-]{1,30}$/i
/** An honest client name: Snapchat answers 403 to a Chrome user agent that doesn't behave like Chrome. */
const UA = 'contacts.thomasrosen.me (profile photo import)'
const SIZE = 512

const fail = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } })

/** The profile picture URL from a profile page, or undefined. */
export function snapchatPhotoUrl(html: string): string | undefined {
  const raw =
    html.match(/\\?"profilePictureUrl\\?"\s*:\s*\\?"(https:[^"\\]+)/)?.[1] ??
    html.match(/<img[^>]*class="[^"]*avatar[^"]*"[^>]*src="(https:[^"]+)"/)?.[1]
  if (!raw) return
  const url = raw.replace(/&amp;/g, '&')
  if (!/^https:\/\/[a-z0-9.-]+\.sc-cdn\.net\//i.test(url)) return
  return url.replace(/_RS0,\d+_/, `_RS0,${SIZE}_`)
}

export async function snapchatPhoto(url: URL): Promise<Response> {
  const user = (url.searchParams.get('user') ?? '').trim().replace(/^@/, '')
  if (!USERNAME.test(user)) return fail(400, 'invalid username')

  const page = await fetch(`https://www.snapchat.com/@${encodeURIComponent(user)}`, {
    headers: { 'user-agent': UA, accept: 'text/html', 'accept-language': 'de-DE,de;q=0.9,en;q=0.8' },
    cf: { cacheTtl: 3600, cacheEverything: true },
  })
  if (page.status === 404) return fail(404, 'profile not found')
  if (!page.ok) return fail(502, `snapchat answered ${page.status}`)

  const photo = snapchatPhotoUrl(await page.text())
  if (!photo) return fail(404, 'no public profile picture')

  const img = await fetch(photo, { cf: { cacheTtl: 86400, cacheEverything: true } })
  const type = img.headers.get('content-type') ?? ''
  if (!img.ok || !type.startsWith('image/')) return fail(502, `image answered ${img.status}`)
  return new Response(img.body, { headers: { 'content-type': type, 'cache-control': 'private, max-age=3600' } })
}
