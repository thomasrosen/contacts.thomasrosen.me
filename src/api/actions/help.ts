import { findHelp, HELP_GROUPS, helpAll, helpOf, type Help } from '../../help'
import { LOCALES } from '../../i18n/locale'
import { action, ApiError } from '../run'
import { id, list, maybe, object, oneOf, text } from '../schema'

/* How the app works, for whoever uses it from outside: the same documents people read in it (src/help). */

const row = (h: Help) => ({ id: h.id, title: h.title, about: h.about })

export const help = [
  action({
    name: 'get_help',
    title: 'api.get-help',
    about: 'How this address book works: small documents, each about one thing, such as what the app and you can and can not do, the search language, how texts, mentions, transcripts, tables and dates are written, or when something is a fact, field, connection or event. Look here before you write in a format or use a feature you are not sure about, and when the person asks how something works. Without input: all documents with what each says. With "topics": the documents themselves. With "query": those that fit.',
    effect: 'read',
    needs: [],
    input: object({ topics: maybe(list(id('Id of a document.'), 'Which documents to read, by id.', 10)), query: maybe(text('Words to look for, in any language of the app.', { maxLength: 200 })), language: maybe(oneOf(LOCALES, 'Language of the documents; English unless given. Take the one the person speaks when you quote them.')) }),
    run: (_, { topics, query, language = 'en-GB' }) => {
      if (topics?.length)
        return {
          documents: topics.map((x) => {
            const h = helpOf(x, language)
            if (!h) throw new ApiError('missing', `There is no help document "${x}". Call get_help without input for all of them.`)
            return { ...row(h), text: h.text, ...(h.tools.length ? { tools: h.tools } : {}), ...(h.see.length ? { see: h.see } : {}) }
          }),
        }
      if (query?.trim()) {
        // asked in any language, whatever that of the documents is
        const best = new Map<string, number>()
        for (const l of LOCALES) for (const { help: h, score } of findHelp(query, { language: l, loose: true })) best.set(h.id, Math.max(best.get(h.id) ?? 0, score))
        return { documents: [...best].filter(([, s]) => s >= 0.2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([x]) => row(helpOf(x, language)!)) }
      }
      return { groups: HELP_GROUPS.map((group) => ({ group, documents: helpAll(language).filter((h) => h.group === group).map(row) })) }
    },
  }),
]
