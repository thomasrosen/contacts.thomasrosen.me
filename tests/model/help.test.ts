import { existsSync, globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { ACTIONS, BATCH, runAction, type Context } from '../../src/api'
import { findHelp, HELP_GROUPS, helpAll } from '../../src/help'
import { LOCALES } from '../../src/i18n/locale'

/* The documents of the help (docs/README.md): complete in every language, and nothing in them leads nowhere. */

const files = globSync('docs/*/*.md').filter((f) => !/^docs[\\/]dev[\\/]/.test(f)).map((f) => ({ f, ...(/([\w-]+)\/([\w-]+)\.([\w-]+)\.md$/.exec(f.split(path.sep).join('/'))!.slice(1) as unknown as [string, string, string]) }))
const IDS = helpAll().map((h) => h.id)
/** what a document is made of, without its words */
const shape = (text: string) => [...text.matchAll(/^(#+ |[-*] |\d+\. |```|\|)/gm)].map((m) => m[1].replace(/\d+/, '1')).join('')

describe('help', () => {
  it('is there in every language, each document once and in a group', () => {
    const wrong = files.filter((x) => !(HELP_GROUPS as readonly string[]).includes(x[0]) || !LOCALES.includes(x[2]) || LOCALES.some((l) => !files.some((y) => y[0] === x[0] && y[1] === x[1] && y[2] === l)))
    expect(wrong.map((x) => x.f)).toEqual([])
    expect(new Set(IDS).size).toBe(IDS.length)
    expect(IDS.length).toBe(files.length / LOCALES.length)
  })
  for (const l of LOCALES)
    describe(l, () => {
      const all = helpAll(l)
      it('says what each document is about', () => expect(all.filter((h) => !h.title || !h.about || !h.words.length || h.text.length < 200).map((h) => h.id)).toEqual([]))
      it('leads only to what there is', () => {
        const wrong = all.flatMap((h) => [...h.see, ...[...h.text.matchAll(/\]\(help:([^)]*)\)/g)].map((m) => m[1])].filter((x) => x === h.id || !IDS.includes(x)).map((x) => `${h.id}: ${x}`))
        expect(wrong).toEqual([])
        expect(all.flatMap((h) => h.tools.filter((t) => t !== BATCH && !ACTIONS.has(t)).map((t) => `${h.id}: ${t}`))).toEqual([])
      })
      it('says the same as in the other languages', () => {
        const first = helpAll(LOCALES[0])
        expect(all.filter((h) => { const o = first.find((x) => x.id === h.id)!; return shape(o.text) !== shape(h.text) || String(o.tools) !== String(h.tools) || String(o.see) !== String(h.see) }).map((h) => h.id)).toEqual([])
      })
      it('is written like the rest of the app', () => {
        const plain = (s: string) => s.replace(/```[^]*?```|`[^`\n]*`/g, '')
        expect(all.filter((h) => /[–—!]|\p{Extended_Pictographic}/u.test(plain(h.text + h.about + h.title))).map((h) => h.id)).toEqual([])
      })
      it('keeps to one thing each', () => expect(all.filter((h) => h.text.split(/\s+/).length > 450).map((h) => h.id)).toEqual([]))
    })

  it('every button leads to a document', () => {
    const code = globSync('src/components/**/*.tsx').map((f) => readFileSync(f, 'utf8')).join('\n')
    const ids = [...code.matchAll(/<HelpButton id="([^"]*)"/g)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(3)
    expect(ids.filter((x) => !IDS.includes(x))).toEqual([])
  })

  it('is found by what it is about, not by its examples', () => {
    const first = (q: string, language: string) => findHelp(q, { language })[0]?.help.id
    expect(first('Transkript', 'de-DE')).toBe('transcripts')
    expect(first('Wie funktioniert die Suche?', 'de-DE')).toBe('search')
    expect(first('Tabele', 'de-DE')).toBe('tables')
    expect(first('how do I write a transcript', 'en-GB')).toBe('transcripts')
    expect(findHelp('Berlin', { language: 'de-DE' })).toEqual([])
    expect(findHelp('Mira', { language: 'de-DE' })).toEqual([])
  })

  it('can be asked over the API without any permission', async () => {
    const c = { doc: new Y.Doc(), may: () => false } as unknown as Context, run = (input: object) => runAction(ACTIONS, c, 'get_help', input) as Promise<{ documents: { id: string; title: string; text?: string }[]; groups: { documents: unknown[] }[] }>
    expect((await run({})).groups.flatMap((g) => g.documents)).toHaveLength(IDS.length)
    const { documents: [doc] } = await run({ topics: ['transcripts'] })
    expect(doc).toMatchObject({ id: 'transcripts', title: 'Transcripts' })
    expect(doc.text).toContain('- 0:04 **Mira:**')
    expect((await run({ topics: ['transcripts'], language: 'de-DE' })).documents[0].title).toBe('Transkripte')
    // asked in German, answered in English
    expect((await run({ query: 'Wie schreibe ich ein Transkript?' })).documents[0].id).toBe('transcripts')
    await expect(run({ topics: ['nothing'] })).rejects.toThrow('no help document')
  })
})

/* Everything else that is written about the app (README.md, docs/README.md, docs/dev): it leads somewhere, and the files it names are there. */
describe('documentation', () => {
  const pages = ['README.md', 'docs/README.md', ...globSync('docs/dev/*.md')].map((f) => f.split(path.sep).join('/'))
  const read = (f: string) => readFileSync(f, 'utf8')
  /** how GitHub names the place of a heading */
  const anchors = (text: string) => [...text.replace(/```[^]*?```/g, '').matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-'))
  const code = ['src', 'worker', 'tests', 'scripts', 'desktop', 'public', '.github'].flatMap((d) => globSync(`${d}/**`)).map((f) => f.split(path.sep).join('/'))
  const names = new Set(code.map((f) => path.posix.basename(f)))

  it('lists every document', () => {
    const list = read('docs/README.md')
    expect(files.filter((x) => x[2] === LOCALES[0] && !list.includes(`(${x[0]}/${x[1]}.${x[2]}.md)`)).map((x) => x.f)).toEqual([])
    expect(pages.filter((f) => f.startsWith('docs/dev/') && !list.includes(`(${f.slice(5)})`))).toEqual([])
  })
  it('leads only to what there is', () => {
    const wrong = pages.flatMap((f) => [...read(f).replace(/```[^]*?```|`[^`\n]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((to) => !/^(https?:|help:|mailto:)/.test(to)).filter((to) => {
      const [file, anchor] = to.split('#'), where = file ? path.posix.normalize(path.posix.join(path.posix.dirname(f), file)) : f
      if (!existsSync(where)) return true
      return !!anchor && where.endsWith('.md') && !anchors(read(where)).includes(decodeURIComponent(anchor))
    }).map((to) => `${f}: ${to}`))
    expect(wrong).toEqual([])
  })
  it('names only files that are there', () => {
    const wrong = pages.flatMap((f) => [...read(f).replace(/```[^]*?```/g, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1].replace(/\/$/, '')).filter((x) => {
      if (/[<>*…{} ]/.test(x)) return false
      if (/^(src|worker|tests|scripts|desktop|public|\.github)\//.test(x)) return !existsSync(x)
      return /^[\w.-]+\.(tsx?|mjs|cjs|css|swift|nsi|py)$/.test(x) && !names.has(x)
    }).map((x) => `${f}: ${x}`))
    expect(wrong).toEqual([])
  })
})
