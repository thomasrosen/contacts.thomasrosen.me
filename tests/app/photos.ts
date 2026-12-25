import { randomBytes } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'

/** A picture of noise nobody else has, some 100 KB big. */
export function picture(name: string, w = 240, h = 160) {
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4)
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2], 8)
  const rows = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), randomBytes(w * 3)])))
  return { name, mimeType: 'image/png', buffer: Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', deflateSync(rows, { level: 1 })), part('IEND', Buffer.alloc(0))]) }
}

/** Their names are nobody else's: other tests upload to the same library at the same time. */
export async function addPhotos(page: Page, count: number) {
  const batch = randomBytes(4).toString('hex'), names = Array.from({ length: count }, (_, i) => `Foto ${batch} ${i}.png`)
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Fotos' }).click()
  await (await chooser).setFiles(names.map((name) => picture(name)))
  return names
}

/** Sending goes this slowly (bytes per second), so that it is still going on while something is looked at. */
export async function slowSending(page: Page, bytes: number) {
  const net = await page.context().newCDPSession(page)
  await net.send('Network.enable')
  await net.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: bytes })
}

/** A PDF somebody drew: on each page its boxes, in points from the bottom left, `colour` as red, green, blue from 0 to 1. */
export function pdf(pages: { w: number; h: number; boxes: { colour: string; at: [x: number, y: number, w: number, h: number] }[] }[]) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}] >>`]
  pages.forEach(({ w, h, boxes }, i) => {
    const drawn = boxes.map(({ colour, at }) => `${colour} rg ${at.join(' ')} re f`).join('\n')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << >> /Contents ${4 + i * 2} 0 R >>`, `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`)
  })
  let out = '%PDF-1.4\n'
  const starts = objects.map((o, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return at
  })
  const table = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(out)
}
