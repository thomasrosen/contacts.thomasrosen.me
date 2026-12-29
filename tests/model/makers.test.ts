import { expect, test } from 'vitest'
import { guessMakersOf, makerGroups } from '@/model/makers'
import { answerMaker, applyPatch, type Media, type MediaProps } from '@/model/media'
import { memoryLibrary } from './library'

/* Who probably took a photo, learned from the others (src/model/makers.ts). */

type Given = { cam?: string; day: string; name?: string; on?: string[]; front?: boolean } & Pick<MediaProps, 'madeBy' | 'notBy' | 'maybeBy'>
const photo = (id: string, { cam, day, name = 'foto.jpg', on = [], front, ...props }: Given) =>
  ({
    id, name, mime: 'image/jpeg', w: 40, h: 30, createdAt: 0,
    props: { ...props, dates: [{ id: 'd', label: 'Aufgenommen', value: `${day}T12:00` }], ...(cam ? { camera: { make: 'Apple', model: cam, lens: `${cam} ${front ? 'front' : 'back'} camera` } } : {}) },
    links: on.map((thing) => ({ id: `${id}-${thing}`, thing, shape: { t: 'circle', x: 1, y: 1, r: 1 } })),
  }) as unknown as Media
const guesses = (list: Media[], now?: Map<string, string>) => Object.fromEntries(guessMakersOf(list, now).map((g) => [g.id, `${g.by.join('+')} ${g.why}`]))

test('eine Kamera gehört, wem sie um diese Zeit gehört hat', () => {
  const list = [
    photo('a1', { cam: 'iPhone 13', day: '2022-05-01', madeBy: ['anna'] }),
    photo('a2', { cam: 'iPhone 13', day: '2022-06-01', madeBy: ['anna'] }),
    // she has a new one, and Max has hers
    photo('a3', { cam: 'iPhone 16', day: '2025-05-01', madeBy: ['anna'] }),
    photo('m1', { cam: 'iPhone 13', day: '2025-05-01', madeBy: ['max'] }),
    photo('früher', { cam: 'iPhone 13', day: '2022-05-20' }),
    photo('später', { cam: 'iPhone 13', day: '2025-05-10' }),
    photo('neues', { cam: 'iPhone 16', day: '2025-05-10' }),
    photo('fremd', { cam: 'Pixel 9', day: '2025-05-10' }),
    photo('ohne', { day: '2025-05-10' }),
  ]
  expect(guesses(list)).toEqual({ früher: 'anna camera', später: 'max camera', neues: 'anna camera' })
})

test('zwei gleiche Handys unterscheidet die Nummer der Datei', () => {
  const list = [
    photo('a', { cam: 'iPhone 13', day: '2024-07-05', name: 'IMG_0389.jpg', madeBy: ['anna'] }),
    photo('m', { cam: 'iPhone 13', day: '2024-07-05', name: 'IMG_7420.jpg', madeBy: ['max'] }),
    photo('x', { cam: 'iPhone 13', day: '2024-07-05', name: 'IMG_0395.jpg' }),
    photo('y', { cam: 'iPhone 13', day: '2024-07-06', name: 'IMG_7466.jpg' }),
  ]
  expect(guesses(list)).toEqual({ x: 'anna camera', y: 'max camera' })
})

test('ein Selfie verrät, wem die Kamera gehört; wer auf der anderen Seite steht, war es kaum', () => {
  const list = [
    photo('selfie', { cam: 'iPhone 13', day: '2024-07-05', on: ['anna'], front: true }),
    photo('nah', { cam: 'iPhone 13', day: '2024-07-06', on: ['max'] }),
    photo('selbst', { cam: 'iPhone 13', day: '2024-07-06', on: ['anna'] }),
  ]
  expect(guesses(list)).toEqual({ selfie: 'anna selfie', nah: 'anna camera' })
  // merged since
  expect(guesses(list, new Map([['anna', 'clara']])).nah).toBe('clara camera')
})

test('wer sich mit der Rückkamera selbst fotografiert, wird nach ein paar Antworten auch dabei vorgeschlagen', () => {
  const others = Array.from({ length: 60 }, (_, i) => photo(`o${i}`, { cam: 'iPhone 13', day: '2024-07-04', on: ['max'], madeBy: ['anna'] }))
  const own = (n: number, props: Pick<MediaProps, 'madeBy' | 'notBy'>) => Array.from({ length: n }, (_, i) => photo(`s${i}${props.madeBy}`, { cam: 'iPhone 13', day: '2024-07-05', on: ['anna'], ...props }))
  const x = photo('x', { cam: 'iPhone 13', day: '2024-07-06', on: ['anna'] })
  expect(guesses([...others, x])).toEqual({})
  expect(guesses([...others, ...own(3, { madeBy: ['anna'] }), x])).toEqual({ x: 'anna camera' })
  expect(guesses([...others, ...own(3, { madeBy: ['anna'] }), ...own(30, { notBy: ['anna'] }), x])).toEqual({})
})

test('ein Nein gilt für das Foto und zählt bei ähnlichen', () => {
  const list = [
    photo('a', { cam: 'iPhone 13', day: '2024-07-05', madeBy: ['anna'] }),
    photo('x', { cam: 'iPhone 13', day: '2024-08-20' }),
    photo('y', { cam: 'iPhone 13', day: '2024-08-21' }),
  ]
  expect(guesses(list)).toEqual({ x: 'anna camera', y: 'anna camera' })
  list[1] = applyPatch(list[1], answerMaker(list[1], 'me', false, ['anna']), 1)
  expect(list[1].props.notBy).toEqual(['anna'])
  expect(guesses(list)).toEqual({})
  // named by hand after all, and taken off again
  list[1] = applyPatch(list[1], { by: 'me', props: { madeBy: ['anna'] } }, 1)
  expect(list[1].props.notBy).toBeUndefined()
  list[1] = applyPatch(list[1], { by: 'me', props: { madeBy: [] } }, 1)
  expect(list[1].props.notBy).toEqual(['anna'])
})

test('wer hinzufügt, wird gefragt, wenn nichts Besseres bekannt ist', () => {
  const list = [
    photo('a', { cam: 'iPhone 13', day: '2024-07-05', madeBy: ['anna'] }),
    photo('ihres', { cam: 'iPhone 13', day: '2024-07-05', maybeBy: ['max'] }),
    photo('leer', { day: '2024-07-05', maybeBy: ['max'] }),
    photo('Bildschirmfoto', { day: '2024-07-05', name: 'Bildschirmfoto.png', maybeBy: ['max'] }),
    photo('noch eins', { day: '2024-07-05', name: 'Bildschirmfoto.png' }),
  ]
  expect(guesses(list)).toEqual({ ihres: 'anna camera', leer: 'max added', Bildschirmfoto: 'max added' })
  expect(makerGroups(guessMakersOf(list)).map((g) => `${g.by} ${g.ids.length}`).sort()).toEqual(['anna 1', 'max 2'])
})

test('der Server rechnet dasselbe aus und merkt jede Antwort', async () => {
  const { ask } = memoryLibrary()
  const add = (n: number, props: MediaProps) => ask('POST', `/media/photo00${n}`, JSON.stringify({ by: 'me', at: n, name: `IMG_100${n}.jpg`, mime: 'image/jpeg', size: 1, hash: `h${n}`, props: { ...props, camera: { model: 'iPhone 13' }, dates: [{ id: 'd', label: 'Aufgenommen', value: `2024-07-0${n}T10:00` }] }, links: [] }))
  const groups = async (now: [string, string][] = []) => ((await (await ask('POST', '/media/find/makers', JSON.stringify({ now }))).json()) as { by: string[]; ids: string[] }[]).map(({ by, ids }) => [by[0], ...ids])
  await add(1, { madeBy: ['anna'] })
  await add(2, {})
  await add(3, {})
  expect(await groups()).toEqual([['anna', 'photo003', 'photo002']])
  expect(await groups([['anna', 'clara']])).toEqual([['clara', 'photo003', 'photo002']])
  await ask('PATCH', '/media/photo003', JSON.stringify({ by: 'me', props: { madeBy: ['anna'] } }))
  expect(await groups()).toEqual([['anna', 'photo002']])
})
