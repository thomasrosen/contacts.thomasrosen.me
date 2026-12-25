import { uid } from '@/model/ops'
import { addFile, expectFiles } from '@/model/mediaStore'

/** Opens the system's picker and puts what is chosen into the library. `things`: who or what is on them. */
export function pickPhotos(user: string, things: string[] = []) {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.onchange = () => void addFiles([...(input.files ?? [])], user, things)
  input.click()
}

/** One after the other: many at once would fill the memory of a phone. */
export async function addFiles(files: File[], user: string, things: string[] = []) {
  expectFiles(files.length)
  for (const f of files) {
    try {
      await addFile(f, user, things.map((thing) => ({ id: uid(), thing })))
    } catch (err) {
      console.error(f.name, err)
    }
    expectFiles(-1)
  }
}
