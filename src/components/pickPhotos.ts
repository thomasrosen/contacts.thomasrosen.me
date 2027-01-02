import { tr } from '@/i18n'
import { uid } from '@/model/ops'
import { addFile, expectFiles } from '@/model/mediaStore'
import { chooseFiles } from './chooseFiles'
import { useReading } from './photo/pictureSearch'

/**
 * Opens the system's picker and puts what is chosen into the library. `things`: who or what is on them.
 * `areas`: where they go; not said: where those things are, else only to whoever adds them (src/model/areas/files.ts).
 */
export const pickPhotos = (user: string, things: string[] = [], areas?: string[]) => void chooseFiles().then((files) => addFiles(files, user, things, areas))

/** One after the other: many at once would fill the memory of a phone. What could not be added is said. */
export async function addFiles(files: File[], user: string, things: string[] = [], areas?: string[]) {
  expectFiles(files.length)
  const ids: string[] = []
  for (const f of files) {
    try {
      ids.push(await addFile(f, user, things.map((thing) => ({ id: uid(), thing })), areas?.length ? { areas } : {}))
    } catch (err) {
      console.error(f.name, err)
      useReading.setState({ fault: tr('addFiles.failed', { name: f.name, message: (err as Error).message }) })
    }
    expectFiles(-1)
  }
  return ids
}
