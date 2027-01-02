import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, expect, test, vi } from 'vitest'
import { chooseFiles } from '@/components/chooseFiles'

/*
 * The system's picker (src/components/chooseFiles.ts). In Safari only scripts keep a field alive that is not in the
 * page: without one that holds it, it is cleared away while somebody still chooses, and nothing is added.
 */

setFlagsFromString('--expose-gc')
const gc = runInNewContext('gc') as () => void

type Field = { files: File[]; onchange?: () => void; oncancel?: () => void; click: () => void }
let field: WeakRef<Field>
const page = () =>
  vi.stubGlobal('document', {
    createElement: () => {
      const made: Field = { files: [], click: () => {} }
      field = new WeakRef(made)
      return made
    },
  })
/** Somebody takes their time, and the browser tidies up meanwhile. */
const aWhile = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5))
    gc()
  }
}
afterEach(() => vi.unstubAllGlobals())

test('Was lange ausgesucht wird, kommt trotzdem an', async () => {
  page()
  const chosen = chooseFiles(), file = new File(['x'], 'Foto.heic')
  await aWhile()
  const open = field.deref()
  expect(open).toBeDefined()
  open!.files = [file]
  open!.onchange!()
  expect(await chosen).toEqual([file])
})

test('Abgebrochen: nichts gewählt, und das Feld wird nicht länger festgehalten', async () => {
  page()
  const chosen = chooseFiles()
  await aWhile()
  field.deref()!.oncancel!()
  expect(await chosen).toEqual([])
  await aWhile()
  expect(field.deref()).toBeUndefined()
})
