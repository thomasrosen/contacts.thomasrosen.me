import { createFact, dismissSuggestion, draftOf, isOpen, linkWords, liveFacts, saveFact, suggestionsOf, type Draft, type Fact } from '../../model/facts'
import { readSource } from '../../model/factText'
import { setVal } from '../../model/ops'
import { KIND } from '../../model/schema'
import { topicFor } from '../../model/topics'
import { mentionsIn } from '../../model/writtenText'
import { fact, filled, ref } from '../describe'
import { addSources, pageOf, sources } from '../given'
import { action, ApiError, bad, thing, type Context } from '../run'
import { id, list, maybe, object, text, yes, type Of } from '../schema'

/* Facts: short sentences that name people and things. */

const names = maybe(
  list(
    object({ words: text('The words exactly as in the sentence.', { minLength: 1 }), ids: maybe(list(id('Id of the person, organisation, event, place, thing, photo or file. Towns, streets, states and countries need none to be added: "adr:locality|DE|Köln", "adr:street|DE|Köln|Hauptstraße", "adr:region|DE|Sachsen", "adr:country|FR"; those in addresses are found by themselves.'), 'Who or what they mean.', 50)), thing: maybe(text('Instead of ids: the name of a thing or topic such as "Oliven"; made if there is none.', { minLength: 1, maxLength: 200 })) }),
    'What words of the sentence mean. Names that are clear are found by themselves; say it for all that could mean several, for "he", "her mother" and the like, and for things.',
    50,
  ),
)
const about = maybe(list(id('Id.'), 'Whom or what the fact is about where the sentence itself does not name it (ids; also photos and files).', 50))

/** The sentence and what the signs in it say; asks for the permission to see everybody named that way. */
async function sentence(c: Context, given: string): Promise<Draft> {
  const files = new Map((await c.library.all()).map((m) => [m.id, m]))
  for (const m of mentionsIn(given)) for (const x of m.ids) await pageOf(c, x)
  return readSource(c.doc, given.trim(), (x) => files.get(x))
}
async function linked(c: Context, d: Draft, given: Of<typeof names> | undefined): Promise<Draft> {
  for (const n of given ?? []) {
    const from = d.text.indexOf(n.words)
    if (from < 0) throw bad(`"${n.words}" is not in the sentence`)
    if (!n.ids?.length && !n.thing) throw bad(`Say with "ids" or "thing" what "${n.words}" means`)
    const ids: string[] = []
    for (const x of n.ids ?? []) ids.push(await pageOf(c, x))
    if (n.thing) ids.push(topicFor(c.doc, c.user, n.thing))
    d = linkWords(d, { from, to: from + n.words.length }, ids)
  }
  return d
}
const the = (c: Context, x: string): Fact => liveFacts(c.doc).find((f) => f.id === x) ?? missing(x)
const missing = (x: string): never => {
  throw new ApiError('missing', `No fact with id "${x}"`)
}
/** What a fact would add to the address book; only for whoever may read all of that. */
const offered = (c: Context, f: Fact) => (c.may('people.read') && c.may('orgs.read') && c.may('links.read') && c.may('fields.read') ? suggestionsOf(c.doc, f) : [])
const told = (c: Context, f: Fact) => {
  const all = offered(c, f)
  return filled({ ...fact(c, f), unclearHint: isOpen(f) ? 'Some names are not connected yet. Ask the person whom they mean, then use change_fact with "names".' : undefined, suggestions: all.map((s) => ({ key: s.key, says: s.label, value: s.value, about: s.it.id ? { id: s.it.id, name: s.it.name } : undefined, note: s.note, with: s.with })) })
}

export const facts = [
  action({
    name: 'create_fact',
    title: 'api.create-fact',
    about: 'Writes down one fact as a short sentence in the language of the person, German by default ("Anna mag keine Oliven", "Ben war 2019 in Lissabon"). One fact per sentence: split long texts. Use facts for what has no field or connection of its own (likes, abilities, stories, plans); phone numbers, birthdays, jobs and family belong in fields and connections. Always give the source.',
    effect: 'add',
    needs: ['facts.write', 'facts.read'],
    input: object({ text: text('The sentence. Who or what its words mean can stand in it: "@{ID|her sister} plays chess"; that is the same as "names".', { minLength: 1 }), names, about, sources }),
    run: async (c, i) => {
      const said = await sentence(c, i.text), same = liveFacts(c.doc).find((f) => f.text.toLowerCase() === said.text.toLowerCase())
      if (same) throw bad(`This fact is there already (${same.id})`)
      const on: string[] = []
      for (const x of i.about ?? []) on.push(await pageOf(c, x))
      const draft = await linked(c, { ...said, on }, i.names)
      const f = the(c, createFact(c.doc, c.user, { draft }))
      await addSources(c, f.t, i.sources)
      return told(c, the(c, f.id))
    },
  }),
  action({
    name: 'change_fact',
    title: 'api.change-fact',
    about: 'Changes the sentence of a fact, whom it is about, or whom its words mean.',
    effect: 'change',
    needs: ['facts.write', 'facts.read'],
    input: object({ id: id('Id of the fact.'), text: maybe(text('The new sentence, also with "@{ID|words}" (see "source" in the answer).', { minLength: 1 })), names, about, sources }),
    run: async (c, i) => {
      thing(c, i.id, 'write', [KIND.fact])
      const f = the(c, i.id)
      const old = draftOf(c.doc, f), said = i.text === undefined ? undefined : await sentence(c, i.text)
      let d = !said || said.text === f.text ? (said?.fixed ?? []).reduce((d, s) => linkWords(d, s, s.ids), old) : { ...said, on: old.on }
      if (i.about) {
        const on: string[] = []
        for (const x of i.about) on.push(await pageOf(c, x))
        d = { ...d, on }
      }
      d = await linked(c, d, i.names)
      saveFact(c.doc, c.user, f, d)
      await addSources(c, f.t, i.sources)
      return told(c, the(c, i.id))
    },
  }),
  action({
    name: 'get_suggestions',
    title: 'api.get-suggestions',
    about: 'What facts say that is not in fields and connections yet, for example a new person or a phone number. For one fact, or all.',
    effect: 'read',
    needs: ['facts.read', 'people.read', 'orgs.read', 'links.read', 'fields.read'],
    input: object({ fact: maybe(id('Id of a fact.')) }),
    run: (c, i) => ({ suggestions: (i.fact ? [the(c, i.fact)] : liveFacts(c.doc)).flatMap((f) => offered(c, f).map((s) => ({ fact: f.id, text: f.text, key: s.key, says: s.label, value: s.value, about: s.it.id ? { id: s.it.id, name: s.it.name } : undefined, note: s.note, with: s.with }))).slice(0, 300) }),
  }),
  action({
    name: 'answer_suggestion',
    title: 'api.answer-suggestion',
    about: 'Accepts a suggestion (adds what it says to the address book, with the fact as its source) or dismisses it.',
    effect: 'add',
    needs: ['facts.write', 'people.write', 'orgs.write', 'links.write', 'fields.write', 'events.write', 'facts.read', 'people.read', 'orgs.read', 'links.read', 'fields.read'],
    input: object({ fact: id('Id of the fact.'), key: text('Key of the suggestion.'), accept: yes('true: add it. false: never suggest it again.') }),
    run: (c, i) => {
      const s = suggestionsOf(c.doc, the(c, i.fact)).find((x) => x.key === i.key)
      if (!s) throw new ApiError('missing', 'No such suggestion any more')
      if (!i.accept) {
        dismissSuggestion(c.doc, c.user, s)
        return { dismissed: s.label }
      }
      const rest = s.accept(c.user)
      return filled({ added: s.label, stillMissing: rest?.pair && `Which connection there is between ${rest.pair.join(' and ')}: use connect` })
    },
  }),
  action({
    name: 'rename_thing',
    title: 'api.rename-thing',
    about: 'Renames a thing or topic that facts name, such as "Oliven".',
    effect: 'change',
    needs: ['facts.write'],
    input: object({ id: id('Id of the thing.'), name: text('The new name.', { minLength: 1, maxLength: 200 }) }),
    run: (c, i) => {
      setVal(c.doc, c.user, thing(c, i.id, 'write', [KIND.topic]), 'label', i.name.trim())
      return ref(c, i.id)
    },
  }),
]
