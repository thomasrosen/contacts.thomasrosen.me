import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { isEnglish, languageOfText } from '../../src/i18n/detect'
import { bestOf, styleOfCountry } from '../../src/i18n/locale'
import { categoryOf, createCategory, displayName, getThing } from '../../src/model/ops'
import { nameOfWord, setTexts, textsOf, wordText } from '../../src/model/words'

describe('names in more than one language', () => {
  it('knows the translations of what the app came with', () => {
    expect(textsOf(new Y.Doc(), 'Geburtstag')).toEqual({ 'de-DE': 'Geburtstag', 'en-GB': 'Birthday', 'cs-CZ': 'Narozeniny', 'es-ES': 'Cumpleaños', 'fr-FR': 'Anniversaire', 'it-IT': 'Compleanno' })
    // those only in German and English say so
    expect(textsOf(new Y.Doc(), 'ist verheiratet mit')).toEqual({ 'de-DE': 'ist verheiratet mit', 'en-GB': 'is married to' })
  })

  it('shows the language of the app, else English, else what there is', () => {
    const doc = new Y.Doc()
    const name = setTexts(doc, { 'en-GB': 'sails with', fr: 'navigue avec' }, 'en-GB')
    const id = createCategory(doc, 'me', { label: name })
    expect(categoryOf(doc, id).label).toBe('sails with')
    // the German one comes later: the name stays the same, everything reads differently
    setTexts(doc, { ...textsOf(doc, name), 'de-DE': 'segelt mit' }, 'en-GB')
    expect(categoryOf(doc, id)).toMatchObject({ label: 'segelt mit', name: 'sails with' })
    expect(displayName(getThing(doc, id))).toBe('segelt mit')
    expect(nameOfWord(doc, 'Segelt mit')).toBe('sails with')
  })

  it('takes another name when the one that was kept is gone', () => {
    const doc = new Y.Doc()
    expect(setTexts(doc, { 'de-DE': '', fr: 'voisin' }, 'de-DE')).toBe('voisin')
    expect(wordText(doc, 'voisin')).toBe('voisin')
    expect(textsOf(doc, 'voisin')).toEqual({ fr: 'voisin' })
  })
})

describe('languages', () => {
  it('finds the closest one', () => {
    expect(bestOf(['ksh', 'en'], ['de-DE', 'en-GB'])).toBe('de-DE')
    expect(bestOf(['fr', 'en-US'], ['de-DE', 'en-GB'])).toBe('en-GB')
    expect(bestOf(['fr'], ['de-DE', 'en-GB'])).toBeUndefined()
    expect(styleOfCountry('at')).toBe('de-DE')
    expect(styleOfCountry('US')).toBeUndefined()
  })

  it('recognises short texts, and says nothing when it is not sure', () => {
    expect(['is married to', 'ist verheiratet mit', 'travaille chez', 'trabaja con', 'arbeitet bei', 'works at', 'дружит с', 'Freundschaft'].map(languageOfText)).toEqual(['en', 'de', 'fr', 'es', 'de', 'en', 'ru', 'de'])
    expect(['Thomas', 'Team', 'Kiosk 3', ''].map(languageOfText)).toEqual([undefined, undefined, undefined, undefined])
  })
  it('is only sure of English when all of it is', () => {
    const yes = ["Mira doesn't like coriander.", 'Likes cheese', 'Moved to Köln in 2020', 'friends from Leipzig with a birthday in May', 'Works as a carpenter in Zürich']
    const no = ['Mira mag keinen Koriander.', 'Anna hat The Lord of the Rings gelesen', 'Liebt Sushi and Matcha', 'Fan von The Last of Us', 'Spielt Dungeons and Dragons', 'Lea arbeitet bei Google in London', 'vegan', 'Thomas']
    expect(yes.filter((t) => !isEnglish(t))).toEqual([])
    expect(no.filter(isEnglish)).toEqual([])
  })
})
