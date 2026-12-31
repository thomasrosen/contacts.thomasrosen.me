/** The documents of the example address book: entry → its file. */
const text = (type: string, body: string) => () => new Blob([body], { type })

/** A PDF of one page with a few lines. */
function pdf(lines: string[]) {
  const page = `BT /F1 20 Tf 60 760 Td 30 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`
  const parts = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${page.length} >>\nstream\n${page}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let out = '%PDF-1.4\n'
  const at = parts.map((p, i) => {
    const from = out.length
    out += `${i + 1} 0 obj\n${p}\nendobj\n`
    return from
  })
  const xref = out.length
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
}

/** Something that goes up and down like somebody speaking. */
function tone() {
  const rate = 8000, n = rate * 24, data = new DataView(new ArrayBuffer(44 + n))
  const word = (at: number, s: string) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF'), data.setUint32(4, 36 + n, true), word(8, 'WAVEfmt ')
  data.setUint32(16, 16, true), data.setUint16(20, 1, true), data.setUint16(22, 1, true), data.setUint32(24, rate, true), data.setUint32(28, rate, true), data.setUint16(32, 1, true), data.setUint16(34, 8, true)
  word(36, 'data'), data.setUint32(40, n, true)
  for (let i = 0; i < n; i++) data.setUint8(44 + i, 128 + 60 * Math.sin((i / rate) * 220 * 2 * Math.PI) * Math.abs(Math.sin((i / rate) * 5.3) * Math.sin((i / rate) * 1.9) * Math.sin((i / rate) * 0.55 + 0.4)))
  return data.buffer
}

export const TABLE = 'Datum;Objekt;Dauer in Minuten;Beobachtet von\n03.10.2026;Andromedagalaxie;45;Mira Sommer\n17.10.2026;Orionnebel;30;Jonas Sommer\n07.11.2026;Plejaden;25;Amir Haddad\n21.11.2026;Ringnebel;40;Mira Sommer\n'
export const LETTER = ['Sternfreunde Bergheim e. V.', '', 'Einladung zur Nacht der Galaxien', 'am 12. Dezember 2026 um 20 Uhr', '', 'Mira Sommer, Vorsitzende']
export const TALK = '- 0:00 **@{karl|Karl}:** Damals gab es hier noch **kein** Licht.\n- 0:06 **@{karl|Karl}:** Da sah man jeden Stern, und die Milchstraße von einem Berg zum anderen.\n- 0:15 **@{mira|Mira}:** Und heute?\n- 0:17 **@{karl|Karl}:** Heute fahren wir dafür eine Stunde.\n'
export const TEXT = '# Packliste\n\n- Fernglas\n- **Warme** Decke%{c|decke1}\n- Tee\n\n## Unterwegs\n\nTreffpunkt ist der Parkplatz _an der Sternwarte_: https://sternwarte.example/anfahrt\n'

export const CODE = `{
  "name": "Kuppel Bergheim",
  "spiegel": { "durchmesser_mm": 610, "brennweite_mm": 4880 },
  "beobachtungen": [
    { "objekt": "Andromeda", "datum": "2026-12-12", "minuten": 45 },
    { "objekt": "Orionnebel", "datum": "2026-12-14", "minuten": 30 }
  ],
  "geoeffnet": true
}
`

export const RECIPE = '!@{photo-2}\n\n# Kürbissuppe der Sternwarte\n\nWärmt nach langen Nächten in der Kuppel. Das Rezept ist von @{karl|Karl}.\n\nPortionen: 4\nDauer: 1 Stunde 10 Minuten\n\n## Zutaten\n\n- 1 Hokkaido-Kürbis (etwa 1 kg)\n- 2 Zwiebeln\n- 1 Stück Ingwer\n- 800 ml Gemüsebrühe\n- 200 ml Kokosmilch\n- Salz und Pfeffer\n\n### Zum Bestreuen\n\n- 50 g Kürbiskerne\n- etwas Kürbiskernöl\n\n## Zubereitung\n\n### Schneiden\n\nKürbis waschen und mit der Schale in Würfel schneiden, Zwiebeln und Ingwer fein hacken.\n\n!@{photo-3|So klein sollten die Würfel sein}\n\n### Anbraten\n\nZwiebeln und Ingwer 5 Minuten glasig dünsten, dann den Kürbis dazugeben.\n\n### Kochen\n\nBrühe angießen und 25 Minuten köcheln lassen, bis der Kürbis weich ist.\n\n| Topf | Dauer |\n| --- | --- |\n| Ohne Deckel | 30 Minuten |\n| Schnellkochtopf | 8 Minuten |\n\n### Pürieren\n\nKokosmilch dazugeben und fein pürieren. Mit Salz und Pfeffer abschmecken.\n\n### Anrichten\n\nKerne ohne Fett 3 bis 4 Minuten rösten und mit dem Öl über die Suppe geben.\n\n## Gut zu wissen\n\nHält im Kühlschrank drei Tage und schmeckt aufgewärmt noch besser.\n\nQuelle: @{doc-pdf}\n'

/** Two more for the overview of all recipes, one without a picture. */
export const COOKIES = '# Mondkekse\n\nStück: 24\nDauer: 45 Minuten\n\n!@{photo-4}\n\n## Zutaten\n\n- 250 g Mehl\n- 125 g Butter\n- 80 g Zucker\n- 1 Ei\n\n## Zubereitung\n\n1. Alles verkneten und 30 Minuten kalt stellen.\n2. Monde ausstechen und 12 Minuten backen.\n'
/** Written as it comes to mind, without any signs. */
export const TEA = 'Tee für kalte Nächte\n\nZutaten:\n1 l Wasser\n1 Stück Ingwer\n1 Zitrone\n2 EL Honig\n1 Zimtstange\n\nZubereitung:\n1. Ingwer in Scheiben 10 Minuten im Wasser ziehen lassen.\n2. Zitrone und Honig dazugeben und in die Kanne füllen.\n'

export const FILES: Record<string, () => Blob> = {
  'doc-code': text('application/json', CODE),
  'doc-pdf': text('application/pdf', pdf(LETTER)),
  'doc-audio': () => new Blob([tone()], { type: 'audio/wav' }),
}
