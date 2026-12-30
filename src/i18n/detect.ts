import { TEXTS } from './index'
import { baseOf, LOCALES } from './locale'

/*
 * Guesses the language of a few words ("is married to"), on the device and without a model: by the script,
 * by letters and endings only some languages have, by the small words every language is full of, and by the
 * words the app's own texts use. It says nothing when it isn't sure; that is most of the time for one word.
 */

const SCRIPTS: [RegExp, string][] = [
  [/[ぁ-ヿ]/, 'ja'],
  [/[가-힣]/, 'ko'],
  [/[一-鿿]/, 'zh'],
  [/[іїєґ]/i, 'uk'],
  [/[а-яё]/i, 'ru'],
  [/[α-ωά-ώ]/i, 'el'],
  [/[א-ת]/, 'he'],
  [/[پچژگ]/, 'fa'],
  [/[ء-ي]/, 'ar'],
  [/[ऀ-ॿ]/, 'hi'],
  [/[ก-๙]/, 'th'],
]

const split = (s: string) => new Set(s.split(' '))
const SMALL: Record<string, Set<string>> = {
  de: split('der die das den dem des ein eine einer eines ist sind war hat haben mit von vom zu zum zur bei beim für und oder nicht im am auf aus nach ich mein meine kennt arbeitet wohnt'),
  en: split('the a an is are was were has have had with of from to at for and or not in on by my his her their knows works lives'),
  fr: split('le la les un une des du est sont était a avec de chez pour et ou ne pas dans sur par mon ma mes connaît travaille au aux'),
  es: split('el la los las un una es son era está con de del en para y o no por mi su conoce trabaja vive al'),
  it: split('il lo la gli le un una è sono era ha con di del della da per e o non in nel mio mia conosce lavora al'),
  pt: split('o a os as um uma é são era tem com de do da em no na para e ou não por meu minha conhece trabalha ao'),
  nl: split('de het een is zijn was heeft met van bij voor en of niet in op uit naar mijn kent werkt woont'),
  da: split('den det en et er var har med af fra til hos for og eller ikke i på min mit kender arbejder bor'),
  sv: split('den det en ett är var har med av från till hos för och eller inte i på min mitt känner arbetar bor'),
  pl: split('jest są był była ma z ze od do u dla i lub nie w na przy mój moja zna pracuje mieszka'),
  cs: split('je jsou byl byla se si ve z ze od do u pro nebo na při podle můj moje jeho její zná pracuje bydlí'),
  tr: split('bir ve ile için değil bu var benim tanıyor çalışıyor eski'),
  gsw: split('isch hät vo zum bim und nöd mir min mini kännt schafft wohnt'),
}
const LETTERS: [RegExp, string[]][] = [
  [/ß/, ['de']],
  [/[äöü]/, ['de', 'gsw', 'tr', 'sv']],
  [/ñ/, ['es']],
  [/[ãõ]/, ['pt']],
  [/[œêëîïûù]/, ['fr']],
  [/ç/, ['fr', 'pt', 'tr']],
  [/[ąęłńśźż]/, ['pl']],
  [/[ěřůťď]/, ['cs']],
  [/[ğış]/, ['tr']],
  [/å/, ['sv', 'da']],
  [/[æø]/, ['da']],
  [/(ung|heit|keit|schaft|chen|isch|ungen)\b|\bsch|\bge\w+t\b/, ['de']],
  [/(schaft|keit|heit|ungen)(en)?\b/, ['de']],
  [/(ing|tion|ship|ness|ght|ed)\b|\bwh|\bth|\w+'s\b/, ['en']],
  [/(eur|euse|eaux|ment)\b|\b[ldjnqs]'/, ['fr']],
  [/(ción|dad)\b/, ['es']],
  [/(zione|gli)\b/, ['it']],
  [/(ção|ões)\b/, ['pt']],
  [/ij/, ['nl']],
]

const wordsIn = (s: string) => s.toLowerCase().match(/[\p{L}']+/gu) ?? []

let own: Map<string, Set<string>> | undefined
/** The languages of the app that use a word somewhere in their texts. */
function ownWords() {
  if (!own) {
    own = new Map()
    for (const texts of Object.values(TEXTS))
      for (const l of LOCALES)
        for (const w of wordsIn(Object.values(typeof texts[l] === 'object' ? texts[l] : { x: texts[l] ?? '' }).join(' ').replace(/\{\w+\}/g, ' '))) {
          const seen = own.get(w)
          if (seen) seen.add(baseOf(l))
          else own.set(w, new Set([baseOf(l)]))
        }
  }
  return own
}

/** "en" of "is married to"; undefined when it could be anything. */
export function languageOfText(text: string): string | undefined {
  for (const [script, lang] of SCRIPTS) if (script.test(text)) return lang
  const words = wordsIn(text), score = new Map<string, number>()
  const add = (lang: string, n: number) => score.set(lang, (score.get(lang) ?? 0) + n)
  for (const w of words) {
    const small = Object.keys(SMALL).filter((l) => SMALL[l].has(w))
    for (const l of small) add(l, 2 / Math.sqrt(small.length))
    const used = ownWords().get(w)
    if (w.length > 2 && used?.size === 1) add([...used][0], 1.5)
  }
  const line = words.join(' ')
  for (const [sign, langs] of LETTERS) if (sign.test(line)) for (const l of langs) add(l, 1 / Math.sqrt(langs.length))
  const [best, next] = [...score].sort((a, b) => b[1] - a[1])
  return best && best[1] >= 1.4 && best[1] - (next?.[1] ?? 0) >= 0.7 ? best[0] : undefined
}

/** Words that stand in hardly any English sentence, but in many German ones: a title in English does not make the sentence English. */
const GERMAN = split(
  'der die das den dem des ein eine einen einer eines ist sind war hat haben hatte mit von vom zu zum zur bei beim für und oder nicht kein keine keinen auf aus nach ich er sie wir mein meine sein seine ihr ihre im seit wer wo wie alle aber ' +
    'mag liebt hasst will möchte kann spielt spricht isst trinkt fährt geht macht kommt hört liest schaut sammelt lernt studiert heißt wohnt arbeitet kennt wurde gelesen gesehen gespielt gemacht gehört gewesen',
)
/** Certainly English, all of it: only then may a model read it that is good at nothing else (`factsAtHome` in src/model/ai.ts). In doubt: no. */
export const isEnglish = (text: string) => languageOfText(text) === 'en' && !wordsIn(text).some((w) => GERMAN.has(w))
