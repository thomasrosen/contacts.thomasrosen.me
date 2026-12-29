/*
 * What else is to be heard in a recording besides speech: music, a horn, applause ... The model
 * (voices.worker.ts) knows 527 kinds of sounds (AudioSet) and hears two seconds at a time, a new two
 * every second. Here is which of them are told, under which name, and from when to when.
 */

const span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
/** The numbers of the model that count as each kind. The names are in texts.json (`sounds.…`). */
const KINDS = {
  music: span(137, 282),
  singing: [27, 28, 29, ...span(32, 37)],
  applause: [63, 66, 67],
  laughter: span(16, 21),
  crying: [22, 23],
  scream: [14],
  whistle: [40, 402],
  horn: [308, 309, 318],
  siren: [...span(322, 325), 396, 397],
  alarm: [310, 388, 395, 399, 400],
  phone: [389, 390, 391],
  doorbell: [355, 356],
  bells: [200, 201, 207],
  knock: [359],
  dog: span(74, 78),
  cat: [81, 83, 85],
  birds: span(111, 118),
  animal: [...span(86, 91), ...span(93, 106), 132, 133],
  thunder: [286, 287],
  rain: [289, 290, 291],
  water: [288, ...span(292, 295)],
  engine: [314, 326, 343, 346, 347, 351, 353],
  train: span(328, 334),
  plane: span(335, 340),
  tools: [373, 377, 418, 419, 420, 421, 424, 425],
  bang: [...span(426, 433), 436],
  glass: [441, 443, 470],
} as const satisfies Record<string, readonly number[]>
export type SoundKey = keyof typeof KINDS
export const SOUND_KEYS = Object.keys(KINDS) as SoundKey[]
export const isSoundKey = (k: string): k is SoundKey => k in KINDS

export const SOUND_EMOJI: Record<SoundKey, string> = {
  music: '🎵', singing: '🎤', applause: '👏', laughter: '😄', crying: '😢', scream: '😱', whistle: '🎶', horn: '📯', siren: '🚨', alarm: '⏰', phone: '☎️', doorbell: '🛎️', bells: '🔔', knock: '🚪',
  dog: '🐕', cat: '🐈', birds: '🐦', animal: '🐾', thunder: '⛈️', rain: '🌧️', water: '🌊', engine: '🏍️', train: '🚆', plane: '✈️', tools: '🛠️', bang: '💥', glass: '🥂',
}

/** Seconds. */
export type Noise = { from: number; to: number; kind: SoundKey }

export const EAR = 2, EVERY = 1
/** how sure it has to be to begin with, and to go on */
const SURE = 0.35, STILL = 0.12
/**
 * Measured with 26 kinds of sounds mixed into speech: some are never heard where there are none, so
 * a little is enough; others are heard in every bad telephone line.
 */
const ENOUGH: Partial<Record<SoundKey, number>> = {
  applause: 0.12, glass: 0.2, bells: 0.2, crying: 0.2, horn: 0.25, laughter: 0.25, scream: 0.25, thunder: 0.25, rain: 0.25, water: 0.25, alarm: 0.25, doorbell: 0.25, cat: 0.28, knock: 0.28, dog: 0.3, train: 0.3, siren: 0.3, bang: 0.3,
  music: 0.4, birds: 0.42, phone: 0.45, singing: 0.6, animal: 0.62,
}
/** some go together: the first says it better */
const OVER: [SoundKey, SoundKey][] = [['singing', 'music'], ['siren', 'alarm'], ['doorbell', 'bells'], ['thunder', 'rain'], ['rain', 'water'], ['train', 'engine'], ['plane', 'engine'], ['siren', 'engine'], ['horn', 'engine'], ['phone', 'bells'], ['phone', 'alarm'], ['dog', 'animal'], ['cat', 'animal'], ['birds', 'animal']]
/** shorter than this it is no music, only a tone */
const LEAST: Partial<Record<SoundKey, number>> = { music: 5, singing: 4 }

/** For each kind the best of its numbers. `answer`: the 527 of the model, 0 to 1. */
export const heardKinds = (answer: Float32Array): Record<SoundKey, number> =>
  Object.fromEntries(SOUND_KEYS.map((k) => [k, Math.max(...KINDS[k].map((i) => answer[i]))])) as Record<SoundKey, number>

/** `heard`: one for every EVERY seconds, each EAR seconds long. */
export function noises(heard: Record<SoundKey, number>[], end: number): Noise[] {
  const out: Noise[] = []
  for (const kind of SOUND_KEYS) {
    const sure = ENOUGH[kind] ?? SURE
    let open: { from: number; to: number; best: number } | null = null
    const close = () => {
      if (open && open.best >= sure && open.to - open.from + 1 >= (LEAST[kind] ?? 1)) out.push({ from: open.from * EVERY, to: Math.min(end, open.to * EVERY + EAR), kind })
      open = null
    }
    heard.forEach((h, i) => {
      if (h[kind] < Math.min(STILL, sure)) return
      if (open && i - open.to > 2) close()
      open = open ? { ...open, to: i, best: Math.max(open.best, h[kind]) } : { from: i, to: i, best: h[kind] }
    })
    close()
  }
  return out.filter((n) => !OVER.some(([over, under]) => n.kind === under && out.some((x) => x.kind === over && Math.min(x.to, n.to) - Math.max(x.from, n.from) > (n.to - n.from) * 0.6))).sort((a, b) => a.from - b.from || b.to - a.to)
}
