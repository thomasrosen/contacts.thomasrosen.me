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

/** Three seconds of a quiet tone. */
function tone() {
  const rate = 8000, n = rate * 3, data = new DataView(new ArrayBuffer(44 + n))
  const word = (at: number, s: string) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF'), data.setUint32(4, 36 + n, true), word(8, 'WAVEfmt ')
  data.setUint32(16, 16, true), data.setUint16(20, 1, true), data.setUint16(22, 1, true), data.setUint32(24, rate, true), data.setUint32(28, rate, true), data.setUint16(32, 1, true), data.setUint16(34, 8, true)
  word(36, 'data'), data.setUint32(40, n, true)
  for (let i = 0; i < n; i++) data.setUint8(44 + i, 128 + 30 * Math.sin((i / rate) * 440 * 2 * Math.PI) * Math.sin((i / n) * Math.PI))
  return data.buffer
}

export const TABLE = 'Datum;Objekt;Dauer in Minuten;Beobachtet von\n03.10.2026;Andromedagalaxie;45;Mira Sommer\n17.10.2026;Orionnebel;30;Jonas Sommer\n07.11.2026;Plejaden;25;Amir Haddad\n21.11.2026;Ringnebel;40;Mira Sommer\n'
export const LETTER = ['Sternfreunde Bergheim e. V.', '', 'Einladung zur Nacht der Galaxien', 'am 12. Dezember 2026 um 20 Uhr', '', 'Mira Sommer, Vorsitzende']
export const TEXT = '# Packliste\n\n- Fernglas\n- **Warme** Decke\n- Tee\n\nTreffpunkt ist der Parkplatz an der Sternwarte.\n'

export const FILES: Record<string, () => Blob> = {
  'doc-pdf': text('application/pdf', pdf(LETTER)),
  'doc-table': text('text/csv', TABLE),
  'doc-text': text('text/markdown', TEXT),
  'doc-audio': () => new Blob([tone()], { type: 'audio/wav' }),
}
