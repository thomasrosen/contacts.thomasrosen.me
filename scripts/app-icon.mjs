// Draws the app icon in all its sizes into public/: `npm run app-icon`.
// The people (Material Symbols "groups") in white on the grey that people without a photo have (ThingAvatar).
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const people = /\sd="([^"]+)"/.exec(readFileSync('node_modules/@material-symbols/svg-400/rounded/groups-fill.svg', 'utf8'))[1]
const FROM = '#d4d4d8', TO = '#71717a' // zinc-300, zinc-500
/** `radius` of the corners and `width` of the people, of 64. */
const draw = ({ radius = 0, width = 44, ground = true }) => {
  const at = (64 - width) / 2, scale = width / 960
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${ground ? `<linearGradient id="g" x2="0" y2="1"><stop stop-color="${FROM}"/><stop offset="1" stop-color="${TO}"/></linearGradient><rect width="64" height="64" rx="${radius}" fill="url(#g)"/>` : ''}<path fill="#fff" transform="translate(${at} ${at + width}) scale(${scale})" d="${people}"/></svg>\n`
}

writeFileSync('public/icon.svg', draw({ radius: 14 }))
const browser = await chromium.launch()
const page = await browser.newPage()
for (const [file, size, look] of [
  // iOS, macOS and Android cut the corners themselves
  ['apple-touch-icon.png', 180, {}],
  ['icons/192.png', 192, { radius: 14 }],
  ['icons/512.png', 512, { radius: 14 }],
  ['icons/maskable.png', 512, { width: 40 }],
  ['icons/mono.png', 512, { width: 40, ground: false }],
]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${draw(look)}`)
  await page.screenshot({ path: `public/${file}`, omitBackground: true })
}
// Windows: the same icon in every size it shows, in one file (desktop/windows), and a small one in colour
// for beside the clock, where the black one of the Mac would not be seen (src/desktop/main.ts)
const look = { radius: 14 }
for (const [file, size] of [['tray-color.png', 16], ['tray-color@2x.png', 32]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${draw(look)}`)
  await page.screenshot({ path: `src/desktop/${file}`, omitBackground: true })
}
/** The picture as numbers: red, green, blue and how much of it shows, row by row. */
const pixels = (size) =>
  page.evaluate(
    async ([svg, size]) => {
      const img = new Image()
      img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
      await img.decode()
      const to = new OffscreenCanvas(size, size).getContext('2d')
      to.drawImage(img, 0, 0, size, size)
      return [...to.getImageData(0, 0, size, size).data]
    },
    [draw(look), size],
  )
/** As Windows keeps small icons: from the bottom row up, blue first, and after it one bit for every dot that is not there. */
function bitmap(rgba, size) {
  const row = Math.ceil(size / 32) * 4, out = Buffer.alloc(40 + size * size * 4 + size * row)
  out.writeUInt32LE(40, 0)
  out.writeInt32LE(size, 4)
  out.writeInt32LE(size * 2, 8)
  out.writeUInt16LE(1, 12)
  out.writeUInt16LE(32, 14)
  out.writeUInt32LE(size * size * 4 + size * row, 20)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const from = ((size - 1 - y) * size + x) * 4, to = 40 + (y * size + x) * 4
      out[to] = rgba[from + 2]
      out[to + 1] = rgba[from + 1]
      out[to + 2] = rgba[from]
      out[to + 3] = rgba[from + 3]
      if (rgba[from + 3] === 0) out[40 + size * size * 4 + y * row + (x >> 3)] |= 0x80 >> (x & 7)
    }
  return out
}
const SIZES = [16, 20, 24, 32, 40, 48, 64, 256], images = []
for (const size of SIZES) {
  if (size < 256) images.push(bitmap(await pixels(size), size))
  else {
    // the big one as a PNG, as Windows wants it
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${draw(look)}`)
    images.push(await page.screenshot({ omitBackground: true }))
  }
}
const head = Buffer.alloc(6 + 16 * images.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(images.length, 4)
let at = head.length
images.forEach((image, n) => {
  const to = 6 + 16 * n
  // 0 stands for 256
  head[to] = head[to + 1] = SIZES[n] & 255
  head.writeUInt16LE(1, to + 4)
  head.writeUInt16LE(32, to + 6)
  head.writeUInt32LE(image.length, to + 8)
  head.writeUInt32LE(at, to + 12)
  at += image.length
})
writeFileSync('desktop/windows/icon.ico', Buffer.concat([head, ...images]))
await browser.close()
