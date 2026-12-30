import { globSync, readFileSync } from 'node:fs'
import { parseAst } from 'rolldown/parseAst'
import { describe, expect, it } from 'vitest'
import file from '../../src/i18n/texts.json'
import type { Text, Texts } from '../../src/i18n'

/* Every text of the app is in texts.json, in every language, and nowhere else (src/i18n/STYLE.md). */

const TEXTS = file.texts as unknown as Record<string, Texts>
const KEYS = Object.keys(TEXTS)
/** Words the address book keeps in German, those the search understands, the sounds in recordings and the symbols of categories: asked for by the word, not by the key. */
const WORDS = ['data', 'holiday', 'legal', 'kin', 'lang', 'searchWords', 'sounds', 'symbols']
const formsOf = (t: Text | undefined) => (t === undefined ? [] : typeof t === 'string' ? [t] : Object.values(t))
const areaOf = (key: string) => key.split('.')[0]

const files = globSync('{src,worker}/**/*.{ts,tsx}').filter((f) => !f.endsWith('.d.ts'))
const code = files.map((f) => ({ f, text: readFileSync(f, 'utf8') }))

describe('texts', () => {
  it('are there in every language', () => {
    // what categories, connections and labels of photos are called may stay German and English: everybody else sees the English one
    const both = (k: string) => areaOf(k) === 'data' && TEXTS[k]['de-DE'] !== undefined && TEXTS[k]['en-GB'] !== undefined
    expect(KEYS.flatMap((k) => file.locales.filter((l) => TEXTS[k][l] === undefined && !both(k)).map((l) => `${k}: ${l}`))).toEqual([])
  })

  it('have the same gaps in every language', () => {
    const gaps = (t: Text | undefined) => [...new Set(formsOf(t).flatMap((x) => x.match(/\{\w+\}/g) ?? []))].sort().join(' ')
    expect(KEYS.filter((k) => new Set(file.locales.flatMap((l) => (TEXTS[k][l] === undefined ? [] : [gaps(TEXTS[k][l])]))).size > 1)).toEqual([])
  })

  it('have the plural forms their language needs', () => {
    const wrong = KEYS.flatMap((k) =>
      file.locales.flatMap((l) => {
        const t = TEXTS[k][l]
        if (typeof t === 'string' || !t) return []
        const forms = [...new Intl.PluralRules(l).resolvedOptions().pluralCategories, ...new Intl.PluralRules(l, { type: 'ordinal' }).resolvedOptions().pluralCategories]
        return 'other' in t && Object.keys(t).every((f) => forms.includes(f as Intl.LDMLPluralRule)) ? [] : [`${k}: ${l}`]
      }),
    )
    expect(wrong).toEqual([])
  })

  it('have keys that say where they are and what they do, in order', () => {
    expect(KEYS.filter((k) => !/^[a-zA-Z]+\.[a-z0-9]+(-[a-z0-9]+)*$/.test(k))).toEqual([])
    // by area, then by name: a new one has one place it belongs to, and two threads rarely meet there
    const sorted = [...KEYS].sort((a, b) => (areaOf(a) === areaOf(b) ? (a < b ? -1 : 1) : areaOf(a) < areaOf(b) ? -1 : 1))
    expect(KEYS).toEqual(sorted)
  })

  it('are all used', () => {
    const named = new Set(code.flatMap(({ text }) => [...text.matchAll(/['"`]([a-zA-Z]+\.[a-z0-9-]+)['"`]/g)].map((m) => m[1])))
    expect(KEYS.filter((k) => !named.has(k) && !WORDS.includes(areaOf(k)))).toEqual([])
  })

  it('stand nowhere in the code of the views', () => {
    // (the examples on /components/ are made up and stay as they are)
    // German words the English texts don't have
    const wordsOf = (l: string) => new Set(KEYS.flatMap((k) => formsOf(TEXTS[k][l]).flatMap((t) => t.toLowerCase().match(/\p{L}{3,}/gu) ?? [])))
    const english = wordsOf('en-GB'), german = wordsOf('de-DE')
    const isText = (s: string) => (s.toLowerCase().match(/\p{L}{3,}/gu) ?? []).some((w) => /[äöüß]/.test(w) || (german.has(w) && !english.has(w)))
    /** What people see: text between tags, and what stands in these. */
    const SEEN = new Set(['title', 'label', 'placeholder', 'aria-label', 'alt', 'text', 'subtitle', 'hint', 'yearPlaceholder'])
    const found: string[] = []
    type Node = { type: string; [k: string]: unknown }
    for (const { f, text } of code.filter((c) => /^src\/(?!showcase\/).*\.tsx$/.test(c.f))) {
      const visit = (node: Node, seen: boolean) => {
        if (node.type === 'CallExpression' && ['tr', 'trx', 'known', 'cn'].includes(String((node.callee as Node).name))) return
        const name = node.type === 'JSXAttribute' ? String((node.name as Node).name) : node.type === 'Property' ? String((node.key as Node).name ?? '') : ''
        const inside = name ? SEEN.has(name) : seen
        const said = node.type === 'JSXText' ? String(node.value) : inside && node.type === 'Literal' && typeof node.value === 'string' ? node.value : inside && node.type === 'TemplateElement' ? String((node.value as { cooked: string }).cooked) : ''
        if (said && isText(said)) found.push(`${f}: ${said.trim()}`)
        for (const child of Object.values(node)) for (const c of Array.isArray(child) ? child : [child]) if (c && typeof c === 'object' && 'type' in c) visit(c as Node, inside)
      }
      visit(parseAst(text, { lang: 'tsx' }) as unknown as Node, false)
    }
    expect(found).toEqual([])
  })
})
