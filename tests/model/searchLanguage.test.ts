import { describe, expect, it } from 'vitest'
import { printQuery, readFormal } from '@/model/searchLanguage'
import { describe as describeSearch } from '@/model/searchSays'
import { readSearch, type Known } from '@/model/searchRules'

/* What is typed, and what it means in the formal version: the examples of the plan, in both languages. */

const PEOPLE = ['anna', 'anna becker', 'ben', 'clara', 'stadtchor', 'jo'], PLACES = ['berlin', 'hamburg', 'köln', 'koln', 'bayern', 'deutschland', 'germany', 'new york', 'baden-wurttemberg'], LABELS = ['freunde', 'enge freunde', 'reise'], AREAS = ['familie', 'stadtchor', 'mein bereich']
const longest = (all: string[]) => (words: string[], begun: boolean) => {
  for (let n = words.length; n > 0; n--) {
    const x = words.slice(0, n).join(' ')
    if (all.includes(x) || (begun && n === words.length && x.length > 1 && all.some((a) => a.startsWith(x)))) return n
  }
  return 0
}
const known: Known = { who: longest(PEOPLE), place: longest(PLACES), label: longest(LABELS), area: longest(AREAS), relations: new Map([['mitglied von', 'ist Mitglied von'], ['ist mitglied von', 'ist Mitglied von'], ['arbeitet bei', 'arbeitet bei'], ['member of', 'ist Mitglied von']]) }
/** A Sunday. */
const TODAY = new Date(2026, 11, 27, 12)
const read = (text: string) => {
  const { q } = readSearch(text, known, TODAY)
  return q ? printQuery(q) : ''
}

const EXAMPLES: Record<string, string> = {
  // words and signs
  'Berlin': 'Berlin',
  'Laura Berlin': 'Laura Berlin',
  '"alte Schule" Museum': '"alte Schule" Museum',
  '„alte Schule“': '"alte Schule"',
  'Museum | Theater': 'Museum | Theater',
  'Museum oder Theater': 'Museum | Theater',
  'Museum -Berlin': 'Museum -Berlin',
  'Museum ohne Kasse': 'Museum -Kasse',
  '(Museum oder Theater) Berlin': '(Museum | Theater) Berlin',
  '(Museum oder': 'Museum',
  'H&M': 'H&M',
  'Baden-Württemberg': 'Baden-Württemberg',
  '0171 234567': '"0171 234567"',
  // areas of the address book
  'im Bereich Familie': 'area:"Familie"',
  'Personen im Bereich Familie': 'kind:person area:"Familie"',
  'Bereich Stadtchor oder Familie': 'area:"Stadtchor"|"Familie"',
  'in area Mein Bereich': 'area:"Mein Bereich"',
  'area:"Familie" Berlin': 'area:"Familie" Berlin',
  // no area is called so: words
  'Bereich Garten': 'Bereich Garten',
  // kinds
  'Fotos': 'kind:photo',
  'photos and videos': 'kind:photo|video',
  'Personen und Organisationen': 'kind:person|org',
  'PDFs Rechnung': 'kind:pdf Rechnung',
  'JPG': 'format:jpg',
  'ohne Zuordnung': 'is:unassigned',
  'Kernmitglieder in Berlin': 'is:core in:"Berlin"',
  // who
  'Fotos mit Anna': 'kind:photo with:"Anna"',
  'photos with Anna Becker': 'kind:photo with:"Anna Becker"',
  'Fotos mit Anna und Ben': 'kind:photo with:"Anna" with:"Ben"',
  'Fotos mit Anna oder Ben': 'kind:photo with:"Anna"|"Ben"',
  'Fotos mit Anna ohne Ben': 'kind:photo with:"Anna" -Ben',
  'Fotos von Anna': 'kind:photo about:"Anna"',
  'Fotos erstellt von Anna': 'kind:photo made:"Anna"',
  'photos taken by Anna': 'kind:photo made:"Anna"',
  'Fotos, die von Anna gemacht wurden': 'kind:photo made:"Anna"',
  'Fotos mit Anna als Mila': 'kind:photo with:"Anna=Mila"',
  'Familie von Anna': 'family:"Anna"',
  'Verbindungen von Anna Becker': 'links:"Anna Becker"',
  'Mitglied von Stadtchor': 'rel:"ist Mitglied von=Stadtchor"',
  'members': 'members',
  '@Anna': 'only:"Anna"',
  '#Freunde': 'label:"Freunde"',
  '#enge Freunde Berlin': 'label:"enge Freunde" Berlin',
  '#ffcc00': 'color:#ffcc00',
  // names
  'Personen, die mit A beginnen': 'kind:person name:A*',
  'people whose name starts with A': 'kind:person name:A*',
  'names starting with A': 'name:A*',
  'Personen A*': 'kind:person name:A*',
  'Personen mit A oder B am Anfang': 'kind:person name:A*|B*',
  'Personen A* oder B*': 'kind:person name:A*|B*',
  'Personen von A bis G': 'kind:person name:A..G',
  'Personen A–G': 'kind:person name:A..G',
  'Nachname A bis G': 'last:A..G',
  'Vorname Jo*': 'first:Jo*',
  'last name Becker': 'last:Becker',
  // where
  'Personen in Berlin': 'kind:person in:"Berlin"',
  'Personen in Berlin und Hamburg': 'kind:person in:"Berlin"|"Hamburg"',
  'people in Berlin or New York': 'kind:person in:"Berlin"|"New York"',
  'wohnt in Berlin': 'lives:"Berlin"',
  'Personen, die in Berlin wohnen': 'kind:person lives:"Berlin"',
  'people who live in Berlin': 'kind:person lives:"Berlin"',
  'Personen 10 km um Berlin': 'kind:person near:"Berlin"<10km',
  'Berlin < 10 km': 'near:"Berlin"<10km',
  'Personen > 100 km um Berlin': 'kind:person near:"Berlin">100km',
  '5 km um mich': 'near:me<5km',
  'near Berlin': 'near:"Berlin"<10km',
  'within 20 km of Berlin': 'near:"Berlin"<20km',
  // when
  'Fotos 3. Mai 2024': 'kind:photo date:2024-05-03',
  'photos May 3, 2024': 'kind:photo date:2024-05-03',
  'Fotos vom 3.5.2024': 'kind:photo date:2024-05-03',
  'gestern': 'date:2026-12-26',
  'Termine 3. Mai 2024 18 bis 22 Uhr': 'kind:event date:2024-05-03T18..2024-05-03T22',
  'Fotos Mai 2024': 'kind:photo date:2024-05',
  'Fotos 2024': 'kind:photo date:2024',
  'Sommer 2024': 'date:2024-06..2024-08',
  'letzte Woche': 'date:2026-12-14..2026-12-20',
  'last week': 'date:2026-12-14..2026-12-20',
  'Fotos 2020 bis 2023': 'kind:photo date:2020..2023',
  'photos from 2020 to 2023': 'kind:photo date:2020..2023',
  'Fotos 2020-2023': 'kind:photo date:2020..2023',
  '3. bis 9. Mai 2024': 'date:2024-05-03..2024-05-09',
  'Fotos vor 2020': 'kind:photo date:..2019',
  'Fotos seit 2023': 'kind:photo date:2023..',
  'letzte 3 Monate': 'date:2026-09-27..2026-12-27',
  'vor drei Monaten': 'date:2026-09',
  'three months ago': 'date:2026-09',
  'Fotos 2019 und 2021': 'kind:photo date:2019|2021',
  'Fotos 2015 bis 2017 und Sommer 2024': 'kind:photo date:2015..2017|2024-06..2024-08',
  'Fotos im Mai': 'kind:photo date:--05',
  'photos in May': 'kind:photo date:--05',
  'jeden Sommer': 'date:--06..--08',
  'am 24. Dezember': 'date:--12-24',
  'Termine montags': 'kind:event date:mon',
  'events on Mondays': 'kind:event date:mon',
  'hinzugefügt letzte Woche': 'added:2026-12-14..2026-12-20',
  'Personen geändert heute': 'kind:person changed:2026-12-27',
  // birthdays, age
  'Personen, die im Mai Geburtstag haben': 'kind:person born:--05',
  'Geburtstag im Mai': 'born:--05',
  'people born in May': 'kind:person born:--05',
  'Geburtstag nächste Woche': 'born:--12-28..--01-03',
  'geboren 1990 bis 1999': 'born:1990..1999',
  'vor 1960 geboren': 'born:..1959',
  'gestorben 2020': 'died:2020',
  'Personen > 30 Jahre': 'kind:person age:>30',
  'Personen über 30 Jahre': 'kind:person age:>30',
  'people older than 30': 'kind:person age:>30',
  'Personen 20 bis 30 Jahre': 'kind:person age:20..30',
  // size, order
  'PDFs > 10 MB': 'kind:pdf size:>10MB',
  'PDFs über 10MB': 'kind:pdf size:>10MB',
  'Videos > 5 min': 'kind:video length:>5min',
  'Personen sortiert nach Nachname': 'kind:person sort:last',
  'Fotos neueste zuerst': 'kind:photo sort:newest',
  // the formal version, and both mixed
  'kind:photo with:"Anna" date:2023..': 'kind:photo with:"Anna" date:2023..',
  'Fotos with:"Anna" 2024': 'kind:photo with:"Anna" date:2024',
  '(Fotos in Deutschland) oder (Termine mit Anna)': '(kind:photo in:"Deutschland") | (kind:event with:"Anna")',
  // only small words, and nothing
  'mit': 'mit',
  '': '',
}

describe('was getippt wird', () => {
  it.each(Object.entries(EXAMPLES))('%s', (text, formal) => expect(read(text)).toBe(formal))
})

describe('die formale Fassung', () => {
  it.each(Object.values(EXAMPLES).filter(Boolean))('%s bleibt, wie sie ist', (formal) => expect(printQuery(readFormal(formal)!)).toBe(formal))
  it.each(['kind:', 'kind:dog', 'colour:red', 'date:yesterday', 'kind:photo |', '(kind:photo', 'near:"Berlin"<ten'])('%s ist keine', (s) => expect(readFormal(s)).toBe(null))
})

describe('auf den Chips', () => {
  // read in words and back again; the bare word is no condition
  const back = Object.values(EXAMPLES).filter((f) => f.includes(':') && !/format|"|=/.test(f.replace(/with:"Anna"|in:"Berlin"|lives:"Berlin"/g, '')))
  it.each(back)('%s lässt sich so wieder lesen', (formal) => expect(read(describeSearch(undefined, formal))).toBe(formal))
})
