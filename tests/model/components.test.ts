import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canGuess } from '../../src/showcase/guess'
import { scan } from '../../scripts/scan'

/*
 * Keeps the page /components/ complete, and the components as few and as alike as they are meant to
 * be. The page is made from the code, so most of it needs nothing; where this fails, the message says
 * what is missing.
 */
const found = scan(process.cwd())
const read = (file: string) => readFileSync(file, 'utf8')
const idOf = (file: string) => file.replace(/^src\/components\//, '').replace(/\.tsx$/, '')
const given = [...read('src/showcase/given.tsx').matchAll(/^ {2}'([^']+#\w+)':/gm)].map((m) => m[1])
const examples = [...read('src/showcase/examples.tsx').matchAll(/^ {2}'?([\w/-]+)'?: (?:\(|[A-Z])/gm)].map((m) => m[1])
// the calendar has its examples in a file of its own
const specimens = [...read('src/showcase/calendar/specimens.tsx').matchAll(/file: '([\w-]+)'/g)].map((m) => `calendar/${m[1]}`)
const used = found.components.filter((c) => c.used)

describe('components', () => {
  it('can all be shown on /components/', () => {
    const missing = used.filter((c) => !specimens.includes(idOf(c.file)) && !examples.includes(idOf(c.file)) && !given.includes(`${idOf(c.file)}#${c.name}`) && !c.props.every(canGuess))
    // an example for each of these belongs in src/showcase/given.tsx
    expect(missing.map((c) => `${idOf(c.file)}#${c.name}: ${c.props.filter((p) => !canGuess(p)).map((p) => `${p.name}: ${p.type}`).join(', ')}`)).toEqual([])
  })
  it('have no examples left of components that are gone', () => {
    const now = new Set(found.components.map((c) => `${idOf(c.file)}#${c.name}`)), files = new Set(found.components.map((c) => idOf(c.file)))
    expect(given.filter((x) => !now.has(x))).toEqual([])
    expect(examples.filter((x) => !files.has(x))).toEqual([])
  })
  it('take their icons from one place, and all of them are used', () => {
    expect(found.icons.filter((i) => !i.count).map((i) => i.name)).toEqual([])
    expect(Object.keys((JSON.parse(read('package.json')) as { dependencies: object }).dependencies).filter((x) => /lucide|heroicons|fontawesome|react-icons|tabler/.test(x))).toEqual([])
  })
  it('never get higher than there is room, also with a keyboard', () => {
    // a limit of their own takes the place of the shared one: it has to name it (ui/popover.tsx, ui/dialog.tsx)
    const wrong = readdirSync('src/components', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).flatMap((f) =>
      [...read(`src/components/${f}`).matchAll(/<(\w*(?:Popover|Menu|Sub|Combobox|Autocomplete|Dialog)Content|SheetDialog)\b[^\n]*?className="([^"]*)"/g)].flatMap(([, name, classes]) =>
        classes.split(' ').filter((c) => (/^max-h-/.test(c) || (/Dialog/.test(name) && /^h-/.test(c))) && !/--(available-height|free-h|seen-h)|h-auto/.test(c)).map((c) => `${f}: ${c}`)))
    expect(wrong).toEqual([])
  })
  it('use the sizes of text that have a name', () => {
    expect(found.texts.filter((t) => /px|rem/.test(t.size)).map((t) => `${t.size}: ${t.files.join(', ')}`)).toEqual([])
  })
})
