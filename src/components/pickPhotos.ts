import { uid } from '@/model/ops'
import { addFile, expectFiles } from '@/model/mediaStore'

/**
 * Opens the system's picker and puts what is chosen into the library. `things`: who or what is on them.
 * `areas`: where they go; not said: where those things are, else only to whoever adds them (src/model/areas/files.ts).
 */
export function pickPhotos(user: string, things: string[] = [], areas?: string[]) {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.onchange = () => void addFiles([...(input.files ?? [])], user, things, areas)
  input.click()
}

/** One after the other: many at once would fill the memory of a phone. */
export async function addFiles(files: File[], user: string, things: string[] = [], areas?: string[]) {
  expectFiles(files.length)
  const ids: string[] = []
  for (const f of files) {
    try {
      ids.push(await addFile(f, user, things.map((thing) => ({ id: uid(), thing })), areas?.length ? { areas } : {}))
    } catch (err) {
      console.error(f.name, err)
    }
    expectFiles(-1)
  }
  return ids
}
