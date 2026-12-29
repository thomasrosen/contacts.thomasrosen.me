/*
 * The version of the app and of the server, which is always the same one: they are made from the same
 * code. What is new in it stands in changelog.yaml. Semantic versioning; when which number goes up:
 * CLAUDE.md.
 *
 * Those with the same first number understand each other. All others exchange nothing: each server and
 * each browser says its version with every request, and asks for that of the other before it connects.
 * This file runs everywhere, so it imports nothing.
 */

export const VERSION = '1.22.0'

/** Who does not say its version is from before there were any. */
const FIRST = '1.0.0'
const HEADER = 'x-contacts-version'
/** For every request to a server. */
export const SAYS = { [HEADER]: VERSION }
/** The same for addresses a browser loads by itself. */
export const SAYS_IN_URL = `v=${VERSION}`
/** what a server answers to a version that does not fit */
export const OTHER_VERSION = 426

const parts = (v: string) => v.split('.').map((n) => Number.parseInt(n, 10) || 0)
/** Below 0: `a` is the older one. */
export function order(a: string, b: string): number {
  const x = parts(a), y = parts(b)
  return x[0] - y[0] || (x[1] ?? 0) - (y[1] ?? 0) || (x[2] ?? 0) - (y[2] ?? 0)
}

export type Fit = 'fits' | /** the other one, by a breaking change */ 'newer' | 'older'
export function compare(other: string, own = VERSION): Fit {
  const by = parts(other)[0] - parts(own)[0]
  return by > 0 ? 'newer' : by < 0 ? 'older' : 'fits'
}

/** The answer to somebody whose version does not fit; undefined: it does. */
export function refusal(request: Request, own = VERSION): Response | undefined {
  const said = request.headers.get(HEADER) ?? new URL(request.url).searchParams.get('v') ?? FIRST
  return compare(said, own) === 'fits' ? undefined : Response.json({ version: own }, { status: OTHER_VERSION })
}

/** The version of the server at this address; undefined: not reached. */
export async function versionAt(url: string, init: RequestInit = {}): Promise<string | undefined> {
  const res = await fetch(`${url}/api/who`, { ...init, signal: AbortSignal.timeout(10_000) }).catch(() => null)
  if (!res || res.status >= 500) return undefined
  const who = (await res.json().catch(() => undefined)) as { version?: string } | undefined
  return who?.version ?? FIRST
}
