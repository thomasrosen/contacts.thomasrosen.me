import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

/* For the test: the built website offers a newer version than the one in the built app. */
const to = 'dist/client/desktop', latest = JSON.parse(readFileSync('dist-desktop/latest.json', 'utf8')), server = `${readFileSync('dist-desktop/server.mjs', 'utf8')}\n// newer\n`
latest.built += 1000
latest.files['server.mjs'] = { url: '/desktop/server-newer.mjs', sha256: createHash('sha256').update(server).digest('hex') }
writeFileSync(`${to}/server-newer.mjs`, server)
writeFileSync(`${to}/latest.json`, JSON.stringify(latest))
