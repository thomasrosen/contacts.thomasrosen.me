import { app } from 'electron'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/*
 * The app itself (Electron and what desktop/build.mjs puts around it) is replaced by Sparkle, as in many
 * apps for the Mac: with its own window, which also comes by itself. What runs in the app renews itself
 * without it (updates.ts).
 */

type Sparkle = { start(feed: string): void; /** looks now, and shows its window */ check(): void }

/** undefined: not a Mac, or an app from before Sparkle was in it. `feed`: only for trying it out. */
export function startSparkle(feed: string, note: (text: string) => void): Sparkle | undefined {
  const file = join(process.resourcesPath, 'sparkle.node')
  if (process.platform !== 'darwin' || !app.isPackaged || !existsSync(file)) return undefined
  try {
    const sparkle = createRequire(file)(file) as Sparkle
    sparkle.start(feed)
    return sparkle
  } catch (err) {
    // then the new app is loaded by hand, as before
    note(`Sparkle: ${err instanceof Error ? err.message : err}`)
    return undefined
  }
}
