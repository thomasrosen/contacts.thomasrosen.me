import { runMigrations } from '@/model/migrations'
import { device, signIn } from './server'

/** Before the tests: the categories every address book starts with (the server adds them only when it starts with one that has contacts). */
export default async function setup() {
  await signIn()
  const d = await device()
  await runMigrations(d.doc)
  await d.close()
}
