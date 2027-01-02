import { cents, sum, tidy, type Booking, type Item } from './booking'
import type { Seller } from './seller'
import { fold } from './text'

/*
 * Reads a receipt or a bill: from the lines of text on it, and where they stand, to what was bought,
 * where and for how much. Only rules, no model: names on the left, prices on the right, the total below
 * them, the address above. What it can't make out stays empty and is filled in by hand.
 */

/** `at`: left, top, width and height in percent of the picture; without, the lines stand one below the other. */
export type Printed = { text: string; at?: [number, number, number, number]; tilt?: [number, number, number] }

/** "1,29", and read badly "0, 99" and "1. 89"; thousands "1.234,50" */
const PRICE = String.raw`[-–−]?\s?(?:\d{1,3}(?:[.\s']\d{3})+|\d{1,6})\s?[.,]\s?\d\d(?!\d|[.,]\d)(?:\s?[-–−](?!\d))?`
/** What may stand behind one: the money, the letter of its tax */
const BEHIND = String.raw`\s*(?:€|eur|chf|usd|gbp|\$|£|kč|czk)?\s*(?:\d{1,2}\s?%|\*?[a-h]{1,2}\b|[a-h]\d|[12]|\*)?\s*\*?\s*$`
const AT_END = new RegExp(`(${PRICE})${BEHIND}`, 'i')
const ONLY = new RegExp(String.raw`^\s*(?:€|eur|chf|\$|£)?\s*(${PRICE})${BEHIND}`, 'i')

export function amountIn(text: string): number | undefined {
  const tight = text.replace(/[\s']/g, '').replace(/[–−]/g, '-'), minus = tight.startsWith('-') || tight.endsWith('-')
  const m = /^(\d[\d.,]*)[.,](\d\d)$/.exec(tight.replace(/-/g, ''))
  return m ? (Number(`${m[1].replace(/[.,]/g, '')}.${m[2]}`) || 0) * (minus ? -1 : 1) : undefined
}

// ---------------------------------------------------------------- rows

type Cell = { text: string; x: number; to: number; y: number; h: number }
type Row = { cells: Cell[]; text: string; y: number }

const standing = (l: Printed) => !l.tilt || Math.abs(l.tilt[0]) < 45
/** Lines next to each other are one row, also on a sheet that lies a little askew. `ratio`: width of the picture by its height. */
export function rowsOf(lines: Printed[], ratio = 1): Row[] {
  const placed = lines.filter((l) => l.at && l.text.trim() && standing(l))
  if (!placed.length) return lines.flatMap(({ text }, i) => (text.trim() ? text.split('\n') : []).filter((t) => t.trim()).map((text, j) => ({ text: text.trim(), cells: text.trim().split(/\t|\s{3,}/).map((text, k) => ({ text, x: k, to: k + 1, y: i, h: 1 })), y: i + j / 1000 })))
  const cells = placed.map(({ text, at: [x, y, w, h] = [0, 0, 0, 0], tilt }): Cell => ({ text: text.trim(), x, to: x + w, y: y + h / 2, h: tilt ? tilt[2] : h }))
  const tall = median(cells.map((c) => c.h)), prices = cells.filter((c) => ONLY.test(c.text)), names = cells.filter((c) => !ONLY.test(c.text) && /\p{L}{3}/u.test(c.text))
  // how much lower the right side is: as most lines run, then so that the prices stand next to most names, without going a row too far
  const mid = (c: Cell) => (c.x + c.to) / 2, runs = median(placed.map((l) => (l.tilt ? Math.tan((l.tilt[0] * Math.PI) / 180) * ratio : 0)))
  let slope = runs, best = Infinity
  for (let i = -12; i <= 12 && prices.length > 1; i++) {
    const s = runs + i / 400, off = prices.reduce((sum, p) => sum + Math.min(tall, ...names.filter((n) => n.to < p.x).map((n) => Math.abs(p.y - n.y - s * (mid(p) - mid(n))))), 0) + (Math.abs(i) / 400) * 45 * tall
    if (off < best) [best, slope] = [off, s]
  }
  const level = (c: Cell) => c.y - slope * mid(c)
  const rows: { cells: Cell[]; y: number }[] = []
  for (const c of [...cells].sort((a, b) => level(a) - level(b))) {
    const row = rows.at(-1)
    if (row && level(c) - row.y < tall * 0.5 && !row.cells.some((o) => Math.min(o.to, c.to) - Math.max(o.x, c.x) > 3.5)) {
      row.cells.push(c)
      row.y = row.cells.reduce((sum, c) => sum + level(c), 0) / row.cells.length
    } else rows.push({ cells: [c], y: level(c) })
  }
  return rows.map(({ cells, y }) => {
    const whole: Cell[] = []
    for (const c of cells.sort((a, b) => a.x - b.x)) {
      const before = whole.at(-1)
      // "3," and "29" are one price
      if (before && /\d\s?[.,]$/.test(before.text) && /^\d\d(?!\d)/.test(c.text) && c.x - before.to < 4) whole[whole.length - 1] = { ...before, text: before.text + c.text, to: c.to }
      else whole.push(c)
    }
    return { cells: whole, text: whole.map((c) => c.text).join('  '), y }
  })
}
const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 1

// ---------------------------------------------------------------- what stands there

const TOTAL = /\b(summe|gesamt(betrag|summe|preis)?|zu zahlen|zahlbetrag|rechnungsbetrag|endbetrag|endsumme|total|amount due|grand total|celkem|a pagar|a payer|totaal)\b/
const NOT_TOTAL = /\b(zwischensumme|subtotal|sub total|netto|net|mwst|ust|steuer|tax|vat|tva|dph|iva|rabatt|ersparnis|gespart|punkte|anzahl|artikel)\b/
const PAID = /\b(visa|mastercard|maestro|girocard|ec|bar|karte|kartenzahlung|betrag|paypal|card|cash|geg)\b/
/** Below the prices or beside the name: "2 Stk x 0,95", "0,546 kg x 1,99 EUR/kg" */
const COUNT = new RegExp(String.raw`(?<![\d.,])(\d{1,4}(?:\s?[.,]\s?\d{1,3})?)\s*(?:(stk|stck|stück|st|pcs|pc|ks|kg|g|l|ml|m)(?=x|\P{L}))?[\s._]*[x×*à@][\s_]*(?:€|eur)?\s*(${PRICE})(?:\s*(?:€|eur))?(?:\s*/\s*(?:stk|stück|kg|g|l|m)(?!\p{L}))?`, 'iu')
const PIECES = /^(stk|stck|stück|st|pcs|pc|ks)$/i
/** Not something that was bought. */
const NO_ITEM = /\b(zwischensumme|subtotal|mwst|ust|uid|steuer|tel|datum|beleg|bon|kasse|filiale|bediener|kundennr|rechnung(snummer)?|iban|eur\/kg)\b/

const numberOf = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'))

/** The prices of a badly read column: "2 99", "249", where all others say "2,99". */
function loose(c: Cell | undefined): number | undefined {
  const m = c && /^(\d{1,3})\s?(\d\d)(?:\s*[A-H*])?$/.exec(c.text.trim())
  return m ? Number(`${m[1]}.${m[2]}`) : undefined
}

type Line = { name: string; amount?: number; row: Row; count?: { n: number; unit?: string; each: number } }
function lineOf(row: Row, column: number): Line {
  const text = row.text.replace(/：/g, ':'), count = COUNT.exec(text)
  const found = count && { n: numberOf(count[1]), unit: count[2] && !PIECES.test(count[2]) ? count[2].toLowerCase() : undefined, each: amountIn(count[3]) ?? 0 }
  const rest = count ? `${text.slice(0, count.index)}  ${text.slice(count.index + count[0].length)}` : text
  const end = AT_END.exec(rest), last = row.cells.at(-1), right = row.cells.filter((c) => c.x > 35 && (!column || Math.abs(c.to - column) < 12))
  const guess = end || !column || row.cells.length < 2 || last!.x < 40 ? undefined : right.map(loose).find((n) => n !== undefined)
  const name = (end ? rest.slice(0, end.index) : guess === undefined ? rest : row.cells.filter((c) => c.to < column - 15).map((c) => c.text).join(' ')).replace(/\s+/g, ' ').trim()
  return { name, amount: end ? amountIn(end[1]) : guess, row, count: found || undefined }
}

/** "PEST0" is "PESTO" */
const lettered = (s: string) => s.replace(/(?<=\p{Lu})0(?=\p{Lu}|\s|$)/gu, 'O')
const wordy = (s: string) => (s.match(/\p{L}/gu)?.length ?? 0) >= 2
function itemsIn(rows: Row[], column: number): Item[] {
  const items: (Item & { open?: boolean })[] = []
  let ahead: Line['count']
  for (const row of rows) {
    const { name, amount, count } = lineOf(row, column), before = items.at(-1), said = wordy(name) && !NO_ITEM.test(fold(name))
    const fits = (i: Item) => !!count && Math.abs(count.n * count.each - Math.abs(i.amount)) < 0.011
    if (count && !said) {
      if (before && (before.open || fits(before))) Object.assign(before, { quantity: count.n, unit: count.unit, ...(before.open ? { amount: amount ?? cents(count.n * count.each) / 100, open: false } : {}) })
      else ahead = count
      continue
    }
    if (!said) {
      // the price stands a line lower than the name
      if (amount !== undefined && before?.open && !wordy(name)) Object.assign(before, { amount, open: false })
      continue
    }
    const more = count ?? (ahead && amount !== undefined && Math.abs(ahead.n * ahead.each - amount) < 0.011 ? ahead : undefined)
    if (more || amount !== undefined) ahead = undefined
    items.push({ text: lettered(name).replace(/^[\d]{4,}\s+(?=\p{L})/u, '').replace(/[\s.:*_-]+$/, (s) => (s.startsWith('.') ? '.' : '')), amount: amount ?? (count ? cents(count.n * count.each) / 100 : 0), quantity: more?.n, unit: more?.unit, open: amount === undefined && !count })
  }
  return items.map(({ open, ...i }) => (open ? { ...i, amount: NaN } : i))
}

const two = (s: string) => s.padStart(2, '0')
/** When: "30.12.2026 15:51", "2026-12-30T15:51". */
export function whenIn(text: string): string | undefined {
  const day = /(?<!\d)(\d{1,2})\s?[./]\s?(\d{1,2})\s?[./]\s?(20\d\d|\d\d)(?!\d)/.exec(text), iso = /(?<!\d)(20\d\d)-(\d\d)-(\d\d)(?:[T ]+(\d\d):(\d\d))?/.exec(text)
  const m = day ?? iso
  if (!m) return undefined
  const [y, mo, d] = day ? [day[3].length === 2 ? `20${day[3]}` : day[3], two(day[2]), two(day[1])] : [iso![1], iso![2], iso![3]]
  if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return undefined
  if (!day && iso?.[4]) return `${y}-${mo}-${d}T${iso[4]}:${iso[5]}`
  // the time stands behind it mostly, or a little before
  const near = [text.slice(m.index + m[0].length, m.index + m[0].length + 60), text.slice(Math.max(0, m.index - 40), m.index)]
  const time = near.map((s) => /(?<![\d:])([01]?\d|2[0-3])\s?:\s?([0-5]\d)(?!\d)/.exec(s)).find(Boolean)
  return `${y}-${mo}-${d}${time ? `T${two(time[1])}:${time[2]}` : ''}`
}

const MONEY: [RegExp, string][] = [[/€|\beur\b/i, 'EUR'], [/\bchf\b/i, 'CHF'], [/\bkč|\bczk\b/i, 'CZK'], [/£|\bgbp\b/i, 'GBP'], [/\$|\busd\b/i, 'USD'], [/\bpln\b|\bzł/i, 'PLN']]
const TOWN = /(?:^|[,\s])((?:[A-Z]{1,2}[- ])?\d{4,5})\s+(\p{Lu}[\p{L}.\-/ ]{2,})/u, STREET = /\p{L}[\p{L}.\- ]*\s?\d{1,4}\s?[a-z]?(?:\s?[-–/]\s?\d{1,4})?\s*$/iu
const TAX = /\b([A-Z]{2}\s?\d{8,11}|ATU\s?\d{8}|CHE[-\s]?\d{3}\.\d{3}\.\d{3})\b/, TAX_NO = /\b(?:steuer-?\s?nr|st\.?-?nr|steuernummer)[.:\s]*([\d/ ]{8,16}\d)/i
const TEL = /(?:\btel(?:efon)?|\bfon|\bphone|☎)[.:\s]*(\+?[\d][\d\s/().-]{5,}\d)/i, EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/

const isHead = (t: string) => !wordy(t) || TAX.test(t) || TEL.test(t) || EMAIL.test(t) || TOWN.test(t) || STREET.test(t) || !!whenIn(t) || /^(www\.|uid|ust|steuer|tel|rechnung|quittung|beleg|kassenbon|herzlich|willkommen|vielen dank)/i.test(t)
/** Who it is from: the address is what matters most, the name stands above it. */
function headOf(rows: Row[]): Pick<Seller, 'name' | 'address'> {
  const texts = rows.map((r) => r.text.replace(/\s+/g, ' ').trim()), at = texts.findIndex((t) => TOWN.test(t))
  if (at < 0) return { name: texts.slice(0, 3).find((t) => !isHead(t) && !/\d{3}/.test(t)) }
  const [, code, town] = TOWN.exec(texts[at])!, same = texts[at].slice(0, TOWN.exec(texts[at])!.index).replace(/[,\s·|-]+$/, '').trim()
  // on one line, maybe with the name in front of it, or on the line above
  const parts = same.split(/\s*[,·|•]\s*|\s+-\s+/).filter(Boolean), street = parts.findLast((p) => STREET.test(p)) ?? (at > 0 && STREET.test(texts[at - 1]) ? texts[at - 1] : undefined)
  const own = parts.filter((p) => p !== street), above = texts.slice(0, street && !parts.includes(street) ? at - 1 : at).filter((t) => !isHead(t))
  return { name: own[0] ?? above[0], address: [street, `${code} ${town.trim()}`].filter(Boolean).join(', ') }
}

/** What a receipt or a bill says; nothing without a total. `ratio`: width of the picture by its height. `guessed`: one price could not be read, it is what the others leave of the total. */
export function readReceipt(lines: Printed[], ratio = 1): { booking: Booking; seller: Seller; guessed: boolean } | undefined {
  const rows = rowsOf(lines, ratio), all = rows.map((r) => r.text).join('\n').replace(/：/g, ':')
  const priced = rows.map((r) => AT_END.exec(r.text))
  const amountNear = (i: number) => amountIn(priced[i]?.[1] ?? '') ?? (rows[i + 1] && ONLY.test(rows[i + 1].text) ? amountIn(ONLY.exec(rows[i + 1].text)![1]) : undefined)
  const where = (is: RegExp) => rows.flatMap((r, i) => (is.test(fold(r.text)) && !NOT_TOTAL.test(fold(r.text)) ? [{ i, amount: amountNear(i) }] : [])).filter((x): x is { i: number; amount: number } => x.amount !== undefined)
  const totals = where(TOTAL), found = totals.length ? totals : where(PAID)
  if (!found.length) return undefined
  const end = found[0].i
  // right edge of the prices above the total
  const edges = rows.slice(0, end).flatMap((r) => r.cells.filter((c) => c.x > 35 && ONLY.test(c.text)).map((c) => c.to)), column = edges.length ? median(edges) : 0
  const starts = rows.slice(0, end).findIndex((r, i) => wordy(lineOf(r, column).name) && lineOf(r, column).amount !== undefined && !NO_ITEM.test(fold(r.text)) && !TOWN.test(r.text) && !whenIn(r.text) && i >= 0)
  const head = headOf(rows.slice(0, starts < 0 ? end : starts))
  // names above the first price that could be read are items too
  let from = starts
  const left = (r: Row) => r.cells[0].x
  while (from > 0 && Math.abs(left(rows[from - 1]) - left(rows[starts])) < 3 && wordy(rows[from - 1].text) && !isHead(rows[from - 1].text) && !NO_ITEM.test(fold(rows[from - 1].text))) from--
  let items = starts < 0 ? [] : itemsIn(rows.slice(from, end), column)
  // what the items add up to says which of the totals is meant; else the biggest, which is the one with tax
  const clear = items.filter((i) => !Number.isNaN(i.amount)), adds = sum(clear.map((i) => i.amount))
  const amount = found.find((f) => cents(f.amount) === cents(adds))?.amount ?? found.reduce((a, b) => (b.amount > a.amount ? b : a)).amount
  const open = items.filter((i) => Number.isNaN(i.amount)), rest = sum([amount, -adds])
  // a single price nobody could read is what is missing; names without one are headings or ends of a name
  const guessed = open.length === 1 && rest > 0 && clear.length > 0
  if (guessed) open[0].amount = rest
  items = items.filter((i) => !Number.isNaN(i.amount))
  // more than was paid: these are no items
  if (cents(sum(items.map((i) => i.amount))) > cents(amount) + 1) items = []
  const seller: Seller = {
    ...(head.address ? head : { ...headOf(rows), name: head.name }),
    tel: TEL.exec(all)?.[1].trim(),
    email: EMAIL.exec(all)?.[0],
    taxNo: (TAX.exec(all)?.[1] ?? TAX_NO.exec(all)?.[1])?.replace(/\s/g, ''),
  }
  const booking = tidy({
    amount,
    currency: MONEY.find(([is]) => is.test(all))?.[1] ?? 'EUR',
    date: whenIn(all),
    shop: seller.name,
    items,
  })
  return { booking, seller, guessed }
}
