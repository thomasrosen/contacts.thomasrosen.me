import { expect, test } from 'vitest'
import { inksIn, languageOf } from '@/model/codeInks'

/* The colours of JSON, YAML, logs and code: src/model/codeInks.ts. */

const lang = (name: string, text = '') => languageOf({ name, mime: '' }, text)
/** "key:name string:"Mira"": what gets which colour, without the brackets and commas. */
const said = (name: string, text: string, at = {}) => inksIn(text, lang(name, text), at).filter((p) => p.ink !== 'sign').map((p) => `${p.ink}:${text.slice(p.from, p.to)}`)

test('JSON', () => {
  expect(said('a.json', '{ "name": "Mi\\"ra: {1}", "alt": -4.5e3, "da": true, "x": null } // so')).toEqual(['key:"name"', 'string:"Mi\\"ra: {1}"', 'key:"alt"', 'number:-4.5e3', 'key:"da"', 'word:true', 'key:"x"', 'word:null', 'comment:// so'])
  // a string with an address is no comment
  expect(said('a.json', '["https://sternwarte.example"]')).toEqual(['string:"https://sternwarte.example"'])
})
test('YAML', () => {
  expect(said('a.yaml', '# Kuppel\nname: Bergheim # hier\n"zeit": 20:15\nwerte:\n  - 610\n  - an: true\n  - "x: y"\ntext: |\n  erste: Zeile\n  zweite\nende: ~\n')).toEqual(
    ['comment:# Kuppel', 'key:name', 'string:Bergheim', 'comment:# hier', 'key:"zeit"', 'string:20:15', 'key:werte', 'number:610', 'key:an', 'word:true', 'string:"x: y"', 'key:text', 'string:|\n  erste: Zeile\n  zweite', 'key:ende', 'word:~'])
})
test('XML und HTML', () => expect(said('a.html', '<!-- <b> --><a href="x.html">Los &amp; 3</a>')).toEqual(['comment:<!-- <b> -->', 'key:a', 'word:href', 'string:"x.html"', 'number:&amp;', 'key:a']))
test('Logs', () => expect(said('a.log', '2026-12-29 14:00:01 ERROR Kuppel klemmt\n[2026-12-29T14:00:02Z] warn: Wind 40')).toEqual(['comment:2026-12-29 14:00:01', 'error:ERROR', 'comment:[2026-12-29T14:00:02Z]', 'warn:warn', 'number:40']))
test('Code: jede Sprache hat ihre Kommentare', () => {
  expect(said('a.py', 'def f(x): # "nein"\n  return "ja" + 1')).toEqual(['word:def', 'key:f', 'comment:# "nein"', 'word:return', 'string:"ja"', 'number:1'])
  expect(said('a.ts', "const a = 'b' // c\n/* d\ne */")).toEqual(['word:const', "string:'b'", 'comment:// c', 'comment:/* d\ne */'])
  expect(said('a.sql', 'select 1 -- eins')).toEqual(['word:select', 'number:1', 'comment:-- eins'])
})
test('Einstellungen', () => expect(said('a.toml', '[kuppel]\nname = "Bergheim"\n# so\noffen = true')).toEqual(['word:[kuppel]', 'key:name', 'string:"Bergheim"', 'comment:# so', 'key:offen', 'word:true']))
test('Ohne bekannte Endung sagt der Anfang, was es ist; Prosa bleibt, wie sie ist', () => {
  expect([lang('x', ' {"a": 1}'), lang('x', '<?xml version="1.0"?>')]).toEqual(['json', 'xml'])
  expect(said('LIESMICH', 'Wenn es regnet, for ever: 3 Tage')).toEqual([])
})
test('Mitten aus einer großen Datei', () => {
  // begun inside a comment
  expect(said('a.ts', 'const x\nende */ let y', { later: true })).toEqual(['comment:const x\nende */', 'word:let'])
  // begun inside a string of a file that is one line
  const text = 'halber Text, "noch", ja","name":"Mira"}'
  expect(said('a.json', text, { later: true, within: true }).slice(-2)).toEqual(['key:"name"', 'string:"Mira"'])
})
test('Auch das Unmögliche dauert nicht', () => {
  const start = performance.now()
  for (const name of ['a.json', 'a.yaml', 'a.html', 'a.log', 'a.ts', 'a.py', 'a.toml', 'a.css', 'x']) for (const text of ['"'.repeat(40_000), 'a'.repeat(40_000), ' '.repeat(40_000), '<'.repeat(40_000), '\\"'.repeat(20_000), 'a: '.repeat(13_000), '- '.repeat(20_000)]) inksIn(text, lang(name))
  expect(performance.now() - start).toBeLessThan(3000)
})
test('Ohne Endung sagt der Dateityp, wie etwas geschrieben ist', () => {
  const by = (mime: string) => languageOf({ name: 'Helligkeit', mime })
  expect(['application/ld+json', 'application/xhtml+xml'].map(by)).toEqual(['json', 'xml'])
  expect(['text/x-python', 'text/x-shellscript', 'application/x-sh', 'text/x-ruby', 'text/x-perl', 'text/x-c++src', 'text/x-csrc', 'text/rust', 'text/x-kotlin', 'text/x-log'].map(by)).toEqual(['hashes', 'hashes', 'hashes', 'hashes', 'hashes', 'slashes', 'slashes', 'slashes', 'slashes', 'log'])
})
