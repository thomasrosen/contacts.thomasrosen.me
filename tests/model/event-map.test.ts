import { describe, expect, it, vi } from 'vitest'
import type { AddressParts, AdrFacet } from '@/model/address'
import { eventArea } from '@/model/eventArea'
import { createEvent, eventOf } from '@/model/events'
import { saveGeo } from '@/model/geoCache'
import { missingEntry, targetOf, type GeoEntry } from '@/model/geoData'
import { addProp } from '@/model/ops'
import { ME, newBook, thing } from './book'

// nothing is sent, the page only keeps it
vi.mock('@/browser/page', async (original) => ({ ...(await original<object>()), ask: async () => new Response() }))

const parts: AddressParts = { street: 'Hauptstraße', houseNumber: '5', sublocality: 'Mitte', locality: 'Berlin', region: 'Berlin', country: 'DE' }
const know = (facet: AdrFacet, more: Partial<GeoEntry>) => saveGeo({ ...missingEntry(targetOf(facet, parts)!), missing: undefined, ...more })

describe('Karte eines Termins', () => {
  it('sucht vom Genauen zum Groben und zeigt den Ort so nah, wie er bekannt ist', async () => {
    const doc = await newBook(), id = createEvent(doc, ME)
    addProp(doc, ME, thing(doc, id), 'adr', { value: '', extra: parts as Record<string, string> })
    const now = () => {
      const { sight, target } = eventArea(doc, eventOf(id, thing(doc, id)))
      return { sight, next: target?.facet }
    }

    // somebody else lives in this town: it is known, the house is not
    const town: GeoEntry['bbox'] = [13.1, 52.3, 13.8, 52.7]
    await know('locality', { center: [13.4, 52.52], bbox: town })
    expect(now()).toEqual({ sight: { box: town, zoom: 16 }, next: 'streetAddress' })

    await saveGeo(missingEntry(targetOf('streetAddress', parts)!))
    expect(now().next).toBe('street')
    await saveGeo(missingEntry(targetOf('street', parts)!))
    expect(now().next).toBe('sublocality')
    // only its middle: not as close as a house
    await know('sublocality', { center: [13.4, 52.52], bbox: [13.4, 52.52, 13.4, 52.52] })
    expect(now()).toEqual({ sight: { box: [13.4, 52.52, 13.4, 52.52], zoom: 13 }, next: undefined })

    await know('streetAddress', { center: [13.41, 52.53], bbox: [13.41, 52.53, 13.41, 52.53] })
    expect(now()).toEqual({ sight: { box: [13.41, 52.53, 13.41, 52.53], zoom: 16 }, next: undefined })
  })
})
