/*
 * Link templates of the online profiles (Instagram, Wikipedia …), pure text in and out.
 *
 * A template is a link in which the parts that differ from profile to profile are named groups as
 * in a regular expression: U = username (or article, id), L = language. Everything outside the
 * groups is plain text, so dots and question marks need no escaping:
 *
 *   (?<L>[a-z-]+).wikipedia.org/wiki/(?<U>[^/?#]+)
 *
 * "%" is short for a username: "instagram.com/%". Because only the groups are patterns, the same
 * template works both ways: a pasted link gives the username, a username gives the link.
 */

export type TemplatePart = { raw: string } & ({ type: 'text' } | { type: 'group'; name: string; pattern: string })
export type Template = { parts: TemplatePart[]; regex: RegExp | null; hasLang: boolean; error?: string }

export const USER_GROUP = '(?<U>[^/?#]+)'
export const LANG_GROUP = '(?<L>[a-z-]+)'
/** used for a link when a username has no language of its own */
export const DEFAULT_LANG = 'de'

const GROUP_START = /^\(\?<([A-Za-z][A-Za-z0-9]*)>/
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

/** Index after the ")" that closes the group starting at `from`; -1 when it is never closed. */
function groupEnd(s: string, from: number) {
  let depth = 0
  let inClass = false
  for (let i = from; i < s.length; i++) {
    const c = s[i]
    if (c === '\\') i++
    else if (inClass) inClass = c !== ']'
    else if (c === '[') inClass = true
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i + 1
  }
  return -1
}

/** Without scheme and "www." / "m." – the same profile is linked with and without them. */
const bare = (url: string) => url.trim().replace(/^https?:\/\//i, '').replace(/^(www|m|mobile)\./i, '').replace(/^([a-z-]+)\.m\./i, '$1.')

const cache = new Map<string, Template>()

export function parseTemplate(source: string): Template {
  const known = cache.get(source)
  if (known) return known
  const parts: TemplatePart[] = []
  let text = ''
  let error: string | undefined
  const flush = () => {
    if (text) parts.push({ type: 'text', raw: text })
    text = ''
  }
  for (let i = 0; i < source.length; ) {
    const start = GROUP_START.exec(source.slice(i))
    if (start) {
      const end = groupEnd(source, i)
      if (end < 0) {
        error = 'Eine Klammer ist nicht geschlossen.'
        text += source.slice(i)
        break
      }
      flush()
      const name = start[1].toUpperCase()
      if (name !== 'U' && name !== 'L') error = `„${start[1]}“ ist unbekannt. Möglich sind U (Benutzername) und L (Sprache).`
      parts.push({ type: 'group', name, pattern: source.slice(i + start[0].length, end - 1), raw: source.slice(i, end) })
      i = end
    } else if (source[i] === '%') {
      flush()
      parts.push({ type: 'group', name: 'U', pattern: '[^/?#]+', raw: '%' })
      i++
    } else text += source[i++]
  }
  flush()

  const template: Template = { parts, regex: null, hasLang: parts.some((p) => p.type === 'group' && p.name === 'L'), error }
  const hasUser = parts.some((p) => p.type === 'group' && p.name === 'U')
  if (!error && source.trim()) {
    const seen = new Set<string>()
    const lead = parts[0]
    const body = parts.map((p) => {
      if (p.type === 'text') return escapeRegex(p === lead ? bare(p.raw) : p.raw)
      if (seen.has(p.name)) return `\\k<${p.name}>`
      seen.add(p.name)
      return `(?<${p.name}>${p.pattern})`
    })
    // "de.linkedin.com" is the same site; a template that starts with a group says itself what stands there
    const country = lead.type === 'text' ? '(?:[a-z]{2}\\.)?' : ''
    // a template without a group: the username comes at the end
    if (!hasUser) body.push('(?<U>[^/?#]+)')
    try {
      template.regex = new RegExp(`^${country}${body.join('')}(?:[/?#].*)?$`, 'i')
    } catch {
      template.error = 'Das Muster in einer Klammer ist ungültig.'
    }
  }
  if (cache.size > 500) cache.clear()
  cache.set(source, template)
  return template
}

/** "https://…", or "name.tld/…" without the scheme. */
export const looksLikeUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim()) || /^([\w-]+\.)+[a-z]{2,}\/\S+$/i.test(value.trim())
export const withScheme = (url: string) => (/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`)

const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Username and language read from a link; null when the link does not fit the template. */
export function readUrl(source: string, url: string): { user: string; lang: string } | null {
  const m = parseTemplate(source).regex?.exec(bare(url))
  const user = m?.groups?.U
  return user ? { user: decode(user).replace(/^@/, ''), lang: (m.groups?.L ?? '').toLowerCase() } : null
}

/** "instagram.com/%" + "@max" → "https://instagram.com/max" */
export function fillTemplate(source: string, username: string, lang = '') {
  const user = username.trim().replace(/^@/, '')
  const template = parseTemplate(source.trim())
  if (!source.trim() || !user || template.error) return null
  // spaces would end a link in the middle; anything else stays as typed
  const u = user.replace(/\s+/g, /\/wiki\//.test(source) ? '_' : '%20')
  let filled = false
  const url = template.parts
    .map((p) => {
      if (p.type === 'text') return p.raw
      if (p.name === 'L') return lang.trim().toLowerCase() || DEFAULT_LANG
      filled = true
      return u
    })
    .join('')
  return withScheme(filled ? url : url + u)
}

export type Profile = {
  /** null: a link no username can be read from */
  user: string | null
  /** language code, only when the template has one */
  lang: string
  url: string | null
  /** the value itself is a link */
  isUrl: boolean
}

/** What a stored value (a username or a link) says, with the template of its service. */
export function readProfile(source: string, value: string, lang = ''): Profile {
  const v = value.trim()
  const hasLang = parseTemplate(source).hasLang
  if (looksLikeUrl(v)) {
    const hit = source ? readUrl(source, v) : null
    // article names are written with "_" in the link only
    const user = hit && (/\/wiki\//.test(source) ? hit.user.replace(/_/g, ' ') : hit.user)
    return { user, lang: hit?.lang ?? '', url: withScheme(v), isUrl: true }
  }
  return { user: v.replace(/^@/, '') || null, lang: hasLang ? lang.trim().toLowerCase() || DEFAULT_LANG : '', url: fillTemplate(source, v, lang), isUrl: false }
}
