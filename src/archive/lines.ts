import { number, TEXTS, tr, type Key } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'

/*
 * How it stands, in sentences. The server says them in the language of the computer (menu, terminal). The page
 * may be in another one, so it also gets what they are made of and says them itself.
 */

type Values = Partial<Record<'n' | 'size' | 'part', number>> & { name?: string; port?: string }
export type Line = { text: string; /** since 1.7.1 */ key?: Key; values?: Values; bad?: boolean; part?: number }

const say = (key: Key, { n, size, ...rest }: Values = {}) => tr(key, { ...rest, ...(n === undefined ? {} : { n: number(n) }), ...(size === undefined ? {} : { size: fmtBytes(size) }) })
export const line = (key: Key, values?: Values, more: Pick<Line, 'bad' | 'part'> = {}): Line => ({ text: say(key, values), key, ...(values ? { values } : {}), ...more })
/** In the language of whoever shows it, unless a newer server says something this page does not know. */
export const textOfLine = (l: Line) => (l.key && l.key in TEXTS ? say(l.key, l.values) : l.text)
