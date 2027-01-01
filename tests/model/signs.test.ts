import { markdown } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { expect, test } from 'vitest'
import { signs, signsIn } from '../../src/components/doc/signs'
import { toggleMark } from '../../src/components/doc/textTools'
import { firstLines, noteMarkdown, readable } from '../../src/model/markdown'

/** A text with `‸` where the cursor is, or `‹` and `›` around what is marked; without a page to draw it on. */
function writing(start: string) {
  const at = start.replace('‹', '‸').indexOf('‸'), end = start.indexOf('›') - 1, doc = start.replace(/[‸‹›]/g, '')
  const view = {
    state: EditorState.create({ doc, selection: end > 0 ? { anchor: at, head: end } : { anchor: at }, extensions: [signs, markdown({ extensions: noteMarkdown })] }),
    dispatch(...specs: TransactionSpec[]) {
      ensureSyntaxTree(view.state, view.state.doc.length)
      view.state = view.state.update(...specs).state
      ensureSyntaxTree(view.state, view.state.doc.length)
    },
  }
  ensureSyntaxTree(view.state, doc.length)
  const self = {
    view,
    key(key: string) {
      const all = view.state.facet(keymap).flat().filter((k) => k.key === key)
      if (!all.some((k) => k.run?.(view as unknown as EditorView))) {
        const { from, to, head } = view.state.selection.main
        if (key === 'Backspace') view.dispatch({ changes: { from: from === to ? Math.max(0, head - 1) : from, to }, userEvent: 'delete.backward' })
        if (key === 'Enter') view.dispatch(view.state.replaceSelection('\n'), { userEvent: 'input' })
      }
      return self
    },
    type(text: string) {
      for (const c of text) view.dispatch(view.state.replaceSelection(c), { userEvent: 'input.type' })
      return self
    },
    go(n: number) {
      view.dispatch({ selection: EditorSelection.cursor(n) })
      return self
    },
    bold: () => (toggleMark('strong')(view as unknown as EditorView), self),
    italic: () => (toggleMark('em')(view as unknown as EditorView), self),
    get text() {
      const s = view.state.doc.toString(), { from, to } = view.state.selection.main
      return from === to ? `${s.slice(0, from)}‸${s.slice(from)}` : `${s.slice(0, from)}‹${s.slice(from, to)}›${s.slice(to)}`
    },
  }
  return self
}

test('Zeichen, die niemand sieht, bleiben beim Löschen beisammen', () => {
  expect(writing('ein **Wort**‸').key('Backspace').text).toBe('ein **Wor‸**')
  expect(writing('ein **W‸** da').key('Backspace').text).toBe('ein ‸ da')
  expect(writing('ein ‹da **Wo›rt** hier').key('Backspace').text).toBe('ein ‸**rt** hier')
  expect(writing('[Se‹ite](https://a.de) und› mehr').key('Backspace').text).toBe('Se‸ mehr')
  expect(writing('mit @{x1|ihrem Bruder}‸').key('Backspace').text).toBe('mit @{x1|ihrem Brude‸}')
  expect(writing('# ‸Titel').key('Backspace').text).toBe('‸Titel')
  expect(writing('a\n> ‸b').key('Backspace').text).toBe('a\n‸b')
})
test('Der Cursor steht nie vor dem Zeichen einer Zeile', () => {
  expect(writing('a‸\n> b').go(2).text).toBe('a\n> ‸b')
  expect(writing('a\n- ‸b').key('ArrowLeft').text).toBe('a‸\n- b')
})
test('Ein Leerzeichen am Ende fetter Wörter und eine neue Zeile darin', () => {
  expect(writing('**ein‸** da').type(' Wort').text).toBe('**ein Wort‸** da')
  expect(writing('**ein‸** da').type(' ').go(0).text).toBe('‸**ein**  da')
  expect(writing('**ein ‸Wort**').key('Enter').text).toBe('**ein**\n‸**Wort**')
  expect(writing('- **Wort‸**').key('Enter').text).toBe('- **Wort**\n- ‸')
})
test('Fett und kursiv werden an- und ausgeschaltet, auch über mehrere Zeilen', () => {
  expect(writing('ein ‹Wort› da').bold().text).toBe('ein **‹Wort›** da')
  expect(writing('ein **‹Wort›** da').bold().text).toBe('ein ‹Wort› da')
  expect(writing('**ein ‹Wort› da**').bold().text).toBe('**ein** ‹Wort› **da**')
  expect(writing('‹ein **Wort› da**').bold().text).toBe('**‹ein Wort da›**')
  expect(writing('‹# eins\n- zwei›').italic().text).toBe('# _‹eins_\n- _zwei›_')
  expect(writing('ein ‹**Wo›rt** da').italic().text).toBe('ein ***‹Wo›*rt** da')
})
test('Wo ein Text nur gezeigt wird, stehen seine Wörter ohne Zeichen', () => {
  expect(readable('# Titel\n> **ein** _Zitat_\n> mehr\n\n- [Seite](https://a.de)\n1. snake_case_wort \\* [1:12 Anna]\nund https://b.de')).toBe('Titel\nein Zitat\nmehr\n\n• Seite\n1. snake_case_wort * [1:12 Anna]\nund https://b.de')
})
/** Whatever is done, no half of a pair is left over. */
test('Beliebiges Löschen und Tippen lässt keine halben Zeichen stehen', () => {
  let seed = 7
  const n = (max: number) => (seed = (seed * 48271) % 2147483647) % max
  for (let i = 0; i < 400; i++) {
    const w = writing('‸Ein **fettes Wort** und [eine Seite](https://a.de) da\n> _Zitat hier_ und @{x1|sein Bruder}\n- **eins** zwei')
    const steps: string[] = []
    for (let k = 0; k < 6; k++) {
      const { state } = w.view, max = state.doc.length + 1, { pairs } = signsIn(state, 0, max - 1), what = n(4), place = n(max)
      // the cursor never stands inside a sign
      const out = (at: number) => pairs.reduce((x, p) => (x > p.from && x < p.start ? p.start : x > p.end && x < p.to ? p.to : x), at), a = out(place), b = out(Math.min(max - 1, place + n(12)))
      if (what === 0) w.go(a).key('Backspace')
      else if (what === 1) w.go(a).type('x')
      else if (what === 2) (w.view.dispatch({ selection: { anchor: a, head: b } }), w.key('Backspace'))
      else w.go(a).type(' ')
      steps.push(`${what}: ${w.text}`)
    }
    const text = w.view.state.doc.toString(), count = (r: RegExp) => (text.match(r) ?? []).length
    expect([count(/\*\*/g) % 2, count(/_/g) % 2, count(/@\{x1\|/g) - count(/\}/g)], steps.join('\n')).toEqual([0, 0, 0])
  }
})

test('the first lines of a text for a list: no empty ones, no title twice, mentions stay whole', () => {
  expect(firstLines('# Titel\n\n\n## Treffen\n\n> - **Mira:** @{a|sie}%{c|abc123}\n\n---\n```js\n  \nEnde', 'Titel')).toBe('Treffen\n- **Mira:** @{a|sie}\nEnde')
  expect(firstLines('Titel\nmehr', 'anderer')).toBe('Titel\nmehr')
  const long = `${'a'.repeat(1495)}@{k7Rm2xP|ihr Bruder} war da`
  expect(firstLines(long)).toBe('a'.repeat(1495))
})
