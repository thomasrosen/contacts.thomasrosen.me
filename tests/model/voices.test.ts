import { describe, expect, it } from 'vitest'
import { Resample, Telephone } from '@/model/soundFilter'
import { heardKinds, noises, SOUND_KEYS, type SoundKey } from '@/model/soundKinds'
import { gather, Listener } from '@/model/voiceFind'
import { applyPatch, onlyFound, type Media } from '@/model/media'
import { isVoicemail, meantVoices, momentOf, packTurns, renamed, sayVoice, spansOf, voicesOf, VOICE_COLORS } from '@/model/voices'

const tone = (hz: number, rate: number, seconds: number) => Float32Array.from({ length: rate * seconds }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate))
const loud = (s: Float32Array) => Math.sqrt(s.reduce((n, x) => n + x * x, 0) / s.length)
const file = (props: object = {}, name = 'Aufnahme.m4a') => ({ id: 'ton', seq: 1, name, mime: 'audio/mp4', size: 9, hash: 'x', ready: true, preview: 'none', props, links: [], createdAt: 0, createdBy: 'mira', updatedAt: 0, updatedBy: 'mira' }) as unknown as Media
const turns = [{ from: 0, to: 4, who: 0 }, { from: 3.5, to: 9, who: 1 }, { from: 9.4, to: 12, who: 0 }, { from: 13, to: 14, who: 2 }]
const heard = { voices: packTurns(turns) }

describe('Sprecher', () => {
  it('stehen klein am Eintrag und kommen genauso wieder heraus', () => {
    expect(heard.voices).toEqual([[0, 40, 54, 26], [35, 55], [130, 10]])
    expect(spansOf(heard.voices[0])).toEqual([{ from: 0, to: 4 }, { from: 9.4, to: 12 }])
    expect(onlyFound({ by: 'mira', props: { heard, heardBy: 1 } })).toBe(true)
  })
  it('bekommen Namen, auch zwei denselben, und verlieren sie wieder', () => {
    let m = file({ heard })
    m = applyPatch(m, sayVoice(m, 'mira', voicesOf(m)[1], 'karl'), 1)
    expect(m.links.map((l) => l.thing)).toEqual(['karl'])
    expect(voicesOf(m).map((v) => v.who)).toEqual([undefined, 'karl', undefined])
    // a moment at which nobody else speaks
    expect(momentOf(m, 1)).toBe(6.3)
    m = applyPatch(m, sayVoice(m, 'mira', voicesOf(m)[2], 'karl'), 2)
    const both = voicesOf(m)
    expect(both.map((v) => v.n)).toEqual([[0], [1, 2]])
    expect(m.links).toHaveLength(1)
    // heard anew, in another order: the names stay with the voices
    const again = { ...m, props: { ...m.props, heard: { voices: [heard.voices[1], heard.voices[0], heard.voices[2]] } } }
    expect(voicesOf(again).map((v) => v.who)).toEqual(['karl', undefined])
    m = applyPatch(m, sayVoice(m, 'mira', both[1], null), 3)
    expect([m.props.speakers, m.links]).toEqual([undefined, []])
    m = applyPatch(m, sayVoice(m, 'mira', voicesOf(m)[0], ''), 4)
    expect(voicesOf(m)[0].who).toBe('')
    expect(m.links).toEqual([])
  })
  it('haben alle eine eigene Farbe, dieselbe Person überall dieselbe', () => {
    const many = { voices: Array.from({ length: 9 }, (_, i) => [i * 10, 5]) }, colors = voicesOf(file({ heard: many })).map((v) => v.color)
    expect(new Set(colors).size).toBe(9)
    const one = (who: string) => voicesOf(file({ heard, speakers: [{ at: 6, who }] }))[1].color
    expect(one('karl')).toBe(voicesOf(file({ heard: { voices: [[0, 90]] }, speakers: [{ at: 6, who: 'karl' }] }))[0].color)
    expect(VOICE_COLORS).toContain(one('mira'))
  })
  it('heißen im Transkript wie im Player', () => {
    const text = '[0:00 Sprecher 2] Hallo\n\n[0:05 Sprecher 1] Guten Tag\n\n[0:10 Sprecher 2] Und jetzt?\n\n[0:13 Mira] Gehen wir.', voices = voicesOf(file({ heard }))
    expect([...meantVoices(text, voices)].map(([name, v]) => [name, v.n[0]])).toEqual([['Sprecher 2', 0], ['Sprecher 1', 1]])
    const put = (now: string, ...x: [n: number[], was: string[], name: string, id?: string]) => renamed(now, voices, ...x).reduce((t, p) => t.slice(0, p.from) + p.insert + t.slice(p.to), now)
    expect(put(text, [0], [], 'Karl', 'karl')).toBe(text.replaceAll('Sprecher 2', 'Karl'))
    expect(put(text, [2], ['Mira'], 'Sprecher 3')).toBe(text.replace('Mira', 'Sprecher 3'))
    // as a list the name is a link, and is found by it, whatever it says there
    const list = '- 0:00 **Sprecher 2:** Hallo\n- 0:05 **Sprecher 1:** Um 9:30?\n- 0:10 **Sprecher 2:** Ja'
    const linked = put(list, [0], [], 'Karl', 'karl')
    expect(linked).toBe('- 0:00 **@{karl|Karl}:** Hallo\n- 0:05 **Sprecher 1:** Um 9:30?\n- 0:10 **@{karl|Karl}:** Ja')
    expect(put(linked, [0], ['karl', 'Karl Meier'], 'Sprecher 1')).toBe(list.replaceAll('Sprecher 2', 'Sprecher 1'))
  })
  it('werden an der Stimme erkannt, auch wenn sie gleichzeitig reden', () => {
    const a = Float32Array.from([1, 0, 0]), b = Float32Array.from([0, 1, 0]), piece = (from: number, to: number, slot: number, turn: number, print?: Float32Array) => ({ from, to, slot, turn, sure: !!print, print })
    const { turns: found, prints } = gather([piece(0, 4, 0, 1, a), piece(3, 6, 1, 2, b), piece(7, 10, 1, 3, a), piece(10.2, 10.5, 1, 4)])
    expect(found.map((t) => [t.from, t.to, t.who])).toEqual([[0, 4, 0], [3, 6, 1], [7, 10.5, 0]])
    expect(prints).toHaveLength(2)
  })
  it('gibt es nicht, wo niemand spricht', async () => {
    const nobody = new Float32Array(589 * 7).fill(-20)
    for (let i = 0; i < 589; i++) nobody[i * 7] = 0
    const l = new Listener({ hear: async () => nobody, print: async () => new Float32Array(3) })
    await l.push(new Float32Array(16_000 * 25))
    expect(await l.finish()).toEqual({ turns: [], prints: [] })
  })
})

describe('Geräusche', () => {
  const quiet = () => Object.fromEntries(SOUND_KEYS.map((k) => [k, 0])) as Record<SoundKey, number>
  const at = (n: number, kinds: Partial<Record<SoundKey, number>>, from: number, to: number) => Array.from({ length: n }, (_, i) => ({ ...quiet(), ...(i >= from && i < to ? kinds : {}) }))
  it('beginnen und enden, das Genauere zählt', () => {
    expect(noises(at(20, { applause: 0.5 }, 3, 6), 20)).toEqual([{ kind: 'applause', from: 3, to: 7 }])
    expect(noises(at(20, { siren: 0.6, alarm: 0.5 }, 3, 6), 20).map((n) => n.kind)).toEqual(['siren'])
    // a short tone is no music
    expect(noises(at(20, { music: 0.9 }, 3, 5), 20)).toEqual([])
    expect(noises(at(20, { music: 0.9 }, 3, 20), 20.5)).toEqual([{ kind: 'music', from: 3, to: 20.5 }])
  })
  it('kommen aus den Zahlen des Modells', () => {
    const answer = new Float32Array(527)
    answer[67] = 0.8
    expect(heardKinds(answer).applause).toBeCloseTo(0.8)
  })
})

describe('Ton', () => {
  it('bekommt eine andere Rate, in Stücken wie am Ganzen', () => {
    for (const rate of [44_100, 48_000, 8000]) {
      const sound = tone(440, rate, 1), whole = new Resample(rate).push(sound), parts = new Resample(rate), out: number[] = []
      for (let i = 0; i < sound.length; i += 1111) out.push(...parts.push(sound.subarray(i, i + 1111)))
      out.push(...parts.end())
      expect(Math.abs(out.length - 16_000)).toBeLessThan(40)
      expect(loud(Float32Array.from(out.slice(500, 15_000)))).toBeCloseTo(loud(sound), 2)
      expect(out.slice(0, 500)).toEqual([...whole.slice(0, 500)])
      // too high for the new rate: gone, not somewhere else
      if (rate > 16_000) expect(loud(new Resample(rate).push(tone(12_000, rate, 1)).slice(500, 15_000))).toBeLessThan(0.01)
    }
  })
  it('klingt nach Telefon, wenn oben nichts ist', () => {
    const narrow = new Telephone(), wide = new Telephone(), low = tone(781.25, 16_000, 10), high = tone(5000, 16_000, 10)
    narrow.push(low)
    wide.push(low.map((x, i) => x + high[i] * 0.2))
    expect([narrow.narrow, wide.narrow]).toEqual([true, false])
    const one = { voices: [[0, 200]], narrow: true }
    expect(isVoicemail(file(), one, 20)).toBe(true)
    expect(isVoicemail(file(), one, 2000)).toBe(false)
    expect(isVoicemail(file(), { voices: [[0, 9], [9, 9]], narrow: true }, 20)).toBe(false)
    expect(isVoicemail(file({}, 'Voicemail 12.m4a'), { voices: [[0, 9]] }, 20)).toBe(true)
  })
})
