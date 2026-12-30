/// <reference types="vite/types/importMeta.d.ts" />
import { ORDER, TEXTS } from '../i18n'
import { bestOf, LOCALES } from '../i18n/locale'
import { distance, fold } from '../model/text'

/*
 * The help: small documents about the app, each about one thing, that nobody can change in the app. They
 * are read in it (components/Help.tsx), found by its search, and looked up by an AI (`get_help`,
 * api/actions/help.ts).
 *
 * They lie in `docs/`, next to everything else that is written about the app. A new one needs nothing
 * but its files, one for each language: `docs/<group>/<id>.<locale>.md`. How they are written stands in
 * `docs/README.md`; `npx vitest run help` checks them. `docs/dev` is for people who work on the code
 * and is not part of the help.
 */

const FILES = import.meta.glob<string>(['../../docs/*/*.md', '!../../docs/dev/*.md'], { query: '?raw', import: 'default', eager: true })

/** The folders, in the order they are listed in. */
export const HELP_GROUPS = ['basics', 'search', 'files', 'formats', 'connect'] as const
export type HelpGroup = (typeof HELP_GROUPS)[number]
export type Help = {
  id: string
  group: HelpGroup
  locale: string
  title: string
  /** one sentence: what it says */
  about: string
  /** other words it is found by */
  words: string[]
  /** what of the API it is about */
  tools: string[]
  /** other documents that go with it */
  see: string[]
  /** Markdown, without the title */
  text: string
}

/** Always the first of its group. */
const FIRST = 'what-it-can'
const listOf = (s = '') => s.split(',').map((x) => x.trim()).filter(Boolean)
function read(path: string, file: string): Help {
  const [, group, id, locale] = /([\w-]+)\/([\w-]+)\.([\w-]+)\.md$/.exec(path) ?? []
  const [, head = '', title = '', text = ''] = /^---\n([^]*?)\n---\n+# (.+)\n+([^]*)$/.exec(file.replace(/\r/g, '')) ?? []
  const said = Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]))
  return { id, group: group as HelpGroup, locale, title, about: said.about ?? '', words: listOf(said.words), tools: listOf(said.tools), see: listOf(said.see), text: text.trim() }
}
const ALL = Object.entries(FILES).map(([path, file]) => read(path, file))

const kept = new Map<string, Help[]>()
/** Every document once, in the language that fits best: that of the app, or the one asked for. */
export function helpAll(language?: string): Help[] {
  const wants = language ? [language, ...ORDER] : ORDER, key = wants.join()
  let list = kept.get(key)
  if (!list) {
    const locale = bestOf(wants, LOCALES) ?? LOCALES[0]
    list = ALL.filter((h) => h.locale === locale).sort((a, b) => HELP_GROUPS.indexOf(a.group) - HELP_GROUPS.indexOf(b.group) || Number(b.id === FIRST) - Number(a.id === FIRST) || a.title.localeCompare(b.title, locale))
    kept.set(key, list)
  }
  return list
}
export const helpOf = (id: string, language?: string) => helpAll(language).find((h) => h.id === id)

// ---------------------------------------------------------------- finding

/** Without examples and code: whoever looks for a town does not look for the example with it. */
const plainText = (s: string) => s.replace(/```[^]*?```|`[^`\n]*`|„[^“\n]*“|“[^”\n]*”/g, ' ').replace(/\]\(help:[\w-]+\)/g, ' ').replace(/[#*_|>[\]-]+/g, ' ')
const wordsOf = (s: string) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? []
type Words = { title: string[]; words: string[]; heads: string[]; body: string[] }
const split = new Map<Help, Words>()
function wordsIn(h: Help): Words {
  let w = split.get(h)
  if (!w) {
    const heads = [...h.text.matchAll(/^#+ (.+)$/gm)].map((m) => plainText(m[1])).join(' ')
    w = { title: wordsOf(h.title), words: wordsOf(`${h.words.join(' ')} ${h.id}`), heads: wordsOf(heads), body: wordsOf(`${plainText(h.about)} ${plainText(h.text)}`) }
    split.set(h, w)
  }
  return w
}
/** How well a word fits one of these, 0 to 1: whole, begun, or typed wrong. */
function fits(word: string, list: string[]) {
  let top = 0
  for (const x of list) {
    if (x === word) return 1
    if (word.length > 2 && x.startsWith(word)) top = Math.max(top, 0.9)
    else if (word.length > 3 && x.includes(word)) top = Math.max(top, 0.75)
    else if (word.length > 4 && Math.abs(x.length - word.length) < 2 && distance(word, x) < 2) top = Math.max(top, 0.7)
  }
  return top
}
/** What is only there to ask: "wie funktioniert", "how do I". */
const ASKING = new Set(Object.values(TEXTS['help.question-words'] ?? {}).flatMap((t) => wordsOf(String(t))))

export type HelpFound = { help: Help; /** 0 to 1 */ score: number }
/** The documents that fit, the best first. `loose`: they don't have to have all the words. */
export function findHelp(query: string, { language, loose }: { language?: string; loose?: boolean } = {}): HelpFound[] {
  const all = wordsOf(query), some = all.filter((w) => !ASKING.has(w)), words = some.length ? some : all
  if (!words.length) return []
  return helpAll(language)
    .map((help) => {
      const w = wordsIn(help)
      const each = words.map((x) => Math.max(fits(x, w.title), 0.9 * fits(x, w.words), 0.6 * fits(x, w.heads), 0.4 * fits(x, w.body)))
      return { help, score: !loose && each.some((s) => !s) ? 0 : each.reduce((a, b) => a + b, 0) / words.length }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
}
