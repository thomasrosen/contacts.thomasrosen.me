import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { parse } from 'yaml'
import type { Release } from '../src/model/changelog.ts'

const root = path.resolve(import.meta.dirname, '..')
const FILE = path.join(root, 'changelog.yaml')

/**
 * When the line with a version came into the file and with which commit: on main that is when it was
 * published. So nobody has to write it down, and it can't be wrong. Needs the whole history (fetch-depth: 0).
 */
function published(): Map<string, Pick<Release, 'at' | 'commit'>> {
  const found = new Map<string, Pick<Release, 'at' | 'commit'>>()
  let blame: string
  try {
    if (execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: root, encoding: 'utf8' }).trim() === 'true') return found
    blame = execFileSync('git', ['blame', '--line-porcelain', '--', FILE], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 100_000_000 })
  } catch {
    // not in git, or the file is new
    return found
  }
  let commit = '', at = 0
  for (const line of blame.split('\n')) {
    const start = /^([0-9a-f]{40}) /.exec(line)
    if (start) commit = start[1]
    else if (line.startsWith('committer-time ')) at = Number(line.slice(15))
    else {
      const version = /^\t- version: ['"]?([\d.]+)/.exec(line)?.[1]
      if (version && !/^0+$/.test(commit)) found.set(version, { at: new Date(at * 1000).toISOString(), commit })
    }
  }
  return found
}

export function readChangelog(): Release[] {
  const when = published()
  return (parse(readFileSync(FILE, 'utf8')) as Release[]).map(({ version, ...r }) => ({ version, ...when.get(version), ...r }))
}

/**
 * `virtual:changelog`: all versions up to this one, for the app itself. The same as /changelog.json, which
 * the app that is still open asks for what is new in the next one, so the service worker does not keep it.
 */
export function changelog(): Plugin {
  const name = 'virtual:changelog', id = `\0${name}`
  return {
    name: 'changelog',
    resolveId: (source) => (source === name ? id : undefined),
    load(x) {
      if (x !== id) return
      this.addWatchFile(FILE)
      return `export default ${JSON.stringify(readChangelog())}`
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/changelog.json') return next()
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(readChangelog()))
      })
    },
    generateBundle() {
      if (this.environment.name === 'client') this.emitFile({ type: 'asset', fileName: 'changelog.json', source: JSON.stringify(readChangelog()) })
    },
  }
}
