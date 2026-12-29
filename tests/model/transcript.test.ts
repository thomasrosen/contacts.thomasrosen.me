import { describe, expect, it } from 'vitest'
import { saidIn, transcriptParts, transcriptText } from '@/model/transcript'

describe('Ein Transkript', () => {
  it('ist eine Liste mit der Zeit vor jedem Eintrag', () => {
    const text = transcriptText([
      { text: 'Hallo.', start: 0.4, speaker: 'Anna', id: 'k7' },
      { text: 'Wie geht es dir?', start: 2, speaker: 'Anna', id: 'k7' },
      { text: 'Gut!\nUnd dir?', start: 72, speaker: 'Sprecher 2' },
      { text: 'Auch.', start: 3723 },
    ])
    expect(text).toBe('- 0:00 **@{k7|Anna}:** Hallo. Wie geht es dir?\n- 1:12 **Sprecher 2:** Gut!\n  Und dir?\n- 1:02:03 Auch.')
    expect(transcriptParts(text).map(({ start, name, id, text }) => [start, name, id, text])).toEqual([[0, 'Anna', 'k7', 'Hallo. Wie geht es dir?'], [72, 'Sprecher 2', undefined, 'Gut!\nUnd dir?'], [3723, undefined, undefined, 'Auch.']])
  })
  it('von früher wird genauso gelesen, auch was dazwischen steht', () => {
    const text = 'Am Telefon\n\n[0:01 Anna] Hallo\n\nPause\n\n[1:05] Tschüss'
    expect(transcriptParts(text).map(({ start, name, text }) => [start, name, text])).toEqual([[undefined, undefined, 'Am Telefon'], [1, 'Anna', 'Hallo'], [undefined, undefined, 'Pause'], [65, undefined, 'Tschüss']])
  })
  it('ohne Zeiten nennt nur, wer spricht; ohne beides ist es Text', () => {
    expect(transcriptText([{ text: 'Hallo', speaker: 'Anna' }, { text: 'Hi', speaker: 'Ben' }])).toBe('- **Anna:** Hallo\n- **Ben:** Hi')
    expect(transcriptText([{ text: 'Nur Text' }])).toBe('Nur Text')
    expect(saidIn('- Brot\n- Milch')).toEqual([])
  })
})
