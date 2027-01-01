import { createPublicKey, verify } from 'node:crypto'
import { expect, test } from 'vitest'
import { appcast, publicKey } from '../../scripts/appcast.ts'

const seed = Buffer.alloc(32, 7).toString('base64'), zip = Buffer.from('a new app')
const text = { 'de-DE': 'Neu & „<b>wichtig</b>“', 'en-GB': 'New & “important”' }

test('Liste für Sparkle: Unterschrift passt zum Schlüssel in der App, nur für genau diese Datei', () => {
  const xml = appcast({ zip, url: 'https://example.org/Contacts.zip', seed, release: { version: '1.2.3', summary: text, changes: [{ area: 'general', text }] } })
  const signed = Buffer.from(/edSignature="([^"]+)"/.exec(xml)![1], 'base64')
  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKey(seed), 'base64')]), format: 'der', type: 'spki' })
  expect(verify(null, zip, key, signed)).toBe(true)
  expect(verify(null, Buffer.from('another app'), key, signed)).toBe(false)
  expect(xml).toContain('<sparkle:version>1.2.3</sparkle:version>')
  expect(xml).toContain(`length="${zip.length}"`)
  expect(xml.match(/xml:lang="(\w+)"/g)).toEqual(['xml:lang="de"', 'xml:lang="en"'])
  // what the text says stays text, in the list and in the window
  expect(xml).not.toContain('<b>')
})
