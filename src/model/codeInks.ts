/*
 * Colours for JSON, YAML, XML, logs, settings and code: which letters are a name, a value, a comment.
 * It only looks at the few pages that are to be seen, so a file of many megabytes is as quick as a
 * small one; a parser would first have to go through all of it. The few rules for each kind are
 * enough to find one's way, not to check the file.
 */

export type Ink = 'key' | 'string' | 'number' | 'word' | 'comment' | 'sign' | 'warn' | 'error'
export type Inked = { from: number; to: number; ink: Ink }
export type Language = 'json' | 'yaml' | 'xml' | 'settings' | 'log' | 'css' | 'diff' | 'slashes' | 'hashes' | 'dashes' | 'plain'

const ENDINGS: [Language, RegExp][] = [
  ['json', /\.(json|json5|jsonc|jsonl|ndjson|geojson|topojson|webmanifest|har|ipynb)$/i],
  ['yaml', /\.ya?ml$/i],
  ['xml', /\.(xml|xsd|xslt?|rss|atom|gpx|kml|tcx|x?html?|vue|svelte|plist)$/i],
  ['settings', /\.(toml|ini|cfg|conf|config|env|properties|ics|vcf)$/i],
  ['log', /\.(log|srt|vtt)$/i],
  ['css', /\.(css|scss|less)$/i],
  ['diff', /\.(diff|patch)$/i],
  ['slashes', /\.(m?js|cjs|jsx|tsx?|javascript|typescript|php|java|kt|kotlin|swift|[ch]|csrc|chdr|cpp|hpp|c\+\+(src|hdr)?|cs|csharp|go|golang|rs|rust|proto)$/i],
  ['hashes', /\.(py|python|rb|ruby|pl|perl|sh|shellscript|bash|zsh|fish|ps1|graphql)$|^(dockerfile|makefile)$/i],
  ['dashes', /\.(sql|lua)$/i],
]
/** How a file is written: its ending says it, else its type or how it begins. */
export function languageOf(m: { name: string; mime: string }, text = ''): Language {
  const known = ENDINGS.find(([, is]) => is.test(m.name) || is.test(`.${m.mime.replace(/^[^/]*\/(x-)?(.*\+(?=(json|xml|yaml)$))?/, '')}`))?.[0]
  if (known) return known
  if (/^\s*[[{]\s*(["{[\]}]|$)/.test(text.slice(0, 200))) return 'json'
  if (/^---\s/.test(text)) return 'yaml'
  if (/^\s*<[?!a-z]/i.test(text.slice(0, 200))) return 'xml'
  return 'plain'
}

const STRING = `"[^"\\\\\\n]*(?:\\\\.[^"\\\\\\n]*)*"?`, SINGLE = `'[^'\\\\\\n]*(?:\\\\.[^'\\\\\\n]*)*'?`
const CLOSED = STRING.slice(0, -1)
const NUMBER = `(?<![\\w.])[-+]?(?:0x[\\da-f]+|\\d[\\d_]*(?:\\.\\d+)?(?:e[-+]?\\d+)?)(?![\\w])`
const BLOCK = `\\/\\*[^]*?(?:\\*\\/|$(?![^]))`
const WORDS = 'abstract|and|as|async|await|begin|break|case|catch|class|const|continue|create|def|default|defer|delete|do|done|drop|echo|elif|else|elsif|end|enum|esac|except|export|extends|false|fi|final|finally|fn|for|foreach|from|func|function|go|group|if|impl|implements|import|in|insert|interface|into|is|join|lambda|let|limit|local|loop|match|mod|module|mut|namespace|new|nil|none|not|null|on|or|order|package|pass|private|protected|pub|public|raise|require|return|select|self|set|static|struct|super|switch|table|then|this|throw|trait|true|try|type|undefined|union|unless|update|use|using|values|var|void|when|where|while|with|yield'
/** Everything that has a colour, the first that fits; the name of the group is the colour. */
const rules = (flags: string, ...all: [Ink, string][]) => {
  const inks = all.map(([ink]) => ink)
  return { inks, is: new RegExp(all.map(([, r]) => `(${r})`).join('|'), `g${flags}`) }
}
const code = (comment: string) => rules('im', ['comment', comment], ['string', `"""[^]*?(?:"""|$(?![^]))|'''[^]*?(?:'''|$(?![^]))|${STRING}|${SINGLE}|\`[^\`]*\`?`], ['number', NUMBER], ['word', `(?<![\\w.$-])(?:${WORDS})(?![\\w$-])`], ['key', `(?<![\\w$])[a-z_$][\\w$]*(?=\\()`], ['sign', `[{}()[\\];,]`])

const RULES: Record<Language, ReturnType<typeof rules>> = {
  json: rules('', ['key', `${CLOSED}(?=\\s*:)|(?<![\\w$])[A-Za-z_$][\\w$]*(?=\\s*:)`], ['string', `${STRING}|${SINGLE}`], ['comment', `\\/\\/[^\\n]*|${BLOCK}`], ['number', `(?<![\\w.])-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?`], ['word', '\\b(?:true|false|null|NaN|Infinity)\\b'], ['sign', '[{}[\\],:]']),
  yaml: rules(
    'm',
    ['comment', '(?<=^|\\s)#[^\\n]*'],
    ['sign', '^(?:---|\\.\\.\\.)(?=\\s|$)|(?<=^[ \\t]*(?:- {1,8}){0,8})-(?=\\s|$)|[{}[\\],]|:(?=\\s|$)'],
    ['key', `(?:"[^"\\n]*"|'[^'\\n]*'|(?<=^[ \\t]*|[-{,] {1,8})[^\\s#:,[\\]{}"'&*!|>%@\`-][^\\n#:]{0,200})(?=[ \\t]{0,8}:(?:\\s|$))`],
    // a longer text: all lines below that stand further in
    ['string', '(?<=[:-] {1,8})[|>][-+\\d]{0,2}[ \\t]*\\n(?:(?:[ \\t]*\\n)*(?<deep>[ \\t]+)[^\\n]*(?:\\n(?:\\k<deep>[^\\n]*|[ \\t]*(?=\\n)))*)?'],
    ['word', '(?<=\\s)(?:[&*!][^\\s,\\]}]+|(?:true|false|null|yes|no|on|off|~)(?=[ \\t]*(?:$|[,\\]}]|\\s#)))'],
    ['number', '(?<=\\s|\\[|,)[-+]?(?:0x[\\da-fA-F]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][-+]?\\d+)?)(?=[ \\t]*(?:$|[,\\]}]|\\s#))'],
    ['string', `${STRING}|'[^'\\n]*'?|[^\\s,[\\]{}](?:[^\\n#,\\]}]|(?<!\\s)#|[,\\]}](?=\\S))*(?<=\\S)`],
  ),
  xml: rules('', ['comment', '<!--[^]*?(?:-->|$)'], ['string', `<!\\[CDATA\\[[^]*?(?:\\]\\]>|$)|(?<==\\s{0,8})(?:"[^"]*"?|'[^']*'?)`], ['word', `(?<=<[!?])[\\w-]+|(?<=[\\s"'])[\\w:@.#-]{1,100}(?=\\s{0,8}=\\s{0,8}["'])`], ['key', '(?<=<\\/?)[\\w:.-]+'], ['number', '&#?\\w{1,30};'], ['sign', '<[/!?]?|[/?]?>']),
  settings: rules('m', ['comment', '^[^\\S\\n]*[#;][^\\n]*|(?<=\\s)#[^\\n]*'], ['word', '^[^\\S\\n]*\\[[^\\]\\n]*\\]+'], ['key', `^[^\\S\\n]*(?:export )?[\\w.$-][\\w.$ "-]{0,100}?(?=[^\\S\\n]{0,40}[=:;])`], ['string', `"""[^]*?(?:"""|$(?![^]))|${STRING}|${SINGLE}`], ['word', '(?<![\\w-])(?:true|false|yes|no|on|off|null)(?![\\w-])'], ['number', NUMBER], ['sign', '[=[\\]{},]']),
  log: rules('m', ['comment', '^\\[?\\d{4}-\\d\\d-\\d\\d[T ]\\d\\d:\\d\\d[\\d:.,]*(?:Z|[+-]\\d\\d:?\\d\\d)?\\]?|\\b\\d\\d:\\d\\d:\\d\\d(?:[.,]\\d+)?\\b|\\b(?:DEBUG|TRACE|VERBOSE|debug|trace)\\b'], ['error', '\\b(?:ERROR|FATAL|CRITICAL|SEVERE|PANIC|ERR|error|fatal|critical)\\b'], ['warn', '\\b(?:WARN|WARNING|warn|warning)\\b'], ['key', '\\b(?:INFO|NOTICE|info|notice)\\b|\\b[\\w.-]{1,60}(?==)'], ['string', STRING], ['number', NUMBER]),
  css: rules('im', ['comment', `${BLOCK}|(?<=^|\\s)\\/\\/[^\\n]*`], ['string', `${STRING}|${SINGLE}`], ['word', '@[\\w-]+|!important'], ['key', '(?<=^\\s*|[{;]\\s*)[\\w$-]{1,100}(?=\\s{0,8}:\\s)|--[\\w-]+|\\$[\\w-]+'], ['number', '#[\\da-f]{3,8}\\b|(?<![\\w-])[-+]?(?:\\d*\\.)?\\d+(?:%|[a-z]{1,4}\\b)?'], ['sign', '[{}();,:]']),
  diff: rules('m', ['comment', '^(?:diff|index|---|\\+\\+\\+|new|deleted|similarity|rename)[^\\n]*'], ['word', '^@@[^\\n]*'], ['string', '^\\+[^\\n]*'], ['error', '^-[^\\n]*']),
  slashes: code(`\\/\\/[^\\n]*|${BLOCK}`),
  hashes: code('(?<=^|\\s)#[^\\n]*'),
  dashes: code(`--[^\\n]*|${BLOCK}`),
  plain: rules('m', ['comment', '^[^\\S\\n]*#[^\\n]*'], ['key', '^[\\w.-]{1,60}(?=[^\\S\\n]{0,8}=)'], ['string', '(?<=^[\\w.-]{1,60}[^\\S\\n]{0,8}=)[^\\n]+']),
}
/** Comments over several lines: how they end and begin. */
const LONG: Partial<Record<Language, [end: string, begin: string]>> = { slashes: ['*/', '/*'], css: ['*/', '/*'], dashes: ['*/', '/*'], xml: ['-->', '<!--'] }

/** The colours in a piece of a file. `later`: it is not its beginning; `within`: not even that of a line. */
export function inksIn(text: string, language: Language, { later, within }: { later?: boolean; within?: boolean } = {}): Inked[] {
  const out: Inked[] = [], { inks, is } = RULES[language]
  let from = 0
  if (later && LONG[language]) {
    // it began in the middle of a comment
    const [close, open] = LONG[language], end = text.indexOf(close), begin = text.indexOf(open)
    if (end >= 0 && (begin < 0 || begin > end)) out.push({ from: 0, to: (from = end + close.length), ink: 'comment' })
  }
  // in the middle of a line that never ends nobody knows if this is inside of a string: from the next name on it is clear
  if (within && language === 'json') from = /[{,]\s*(?="[^"\\\n]{0,200}"\s*:)/.exec(text)?.index ?? 0
  is.lastIndex = from
  for (let m = is.exec(text); m; m = is.exec(text)) {
    if (!m[0]) {
      is.lastIndex++
      continue
    }
    const n = groupOf(m, inks, language)
    out.push({ from: m.index, to: m.index + m[0].length, ink: n })
  }
  return out
}
/** Which rule it was. The one for longer texts in YAML has a group of its own inside. */
function groupOf(m: RegExpExecArray, inks: Ink[], language: Language): Ink {
  const inner = language === 'yaml' ? 4 : inks.length
  for (let i = 0; i < inks.length; i++) if (m[i + 1 + (i > inner - 1 ? 1 : 0)] !== undefined) return inks[i]
  return 'sign'
}

/** How each looks: the colours texts have elsewhere in the app, for light and dark. */
export const INKS: Record<Ink, string> = {
  key: 'text-blue-600 dark:text-blue-400',
  string: 'text-emerald-700 dark:text-emerald-400',
  number: 'text-amber-700 dark:text-amber-400',
  word: 'text-violet-600 dark:text-violet-400',
  comment: 'text-muted-foreground',
  sign: 'text-foreground/50',
  warn: 'font-semibold text-orange-600 dark:text-orange-400',
  error: 'font-semibold text-destructive',
}
