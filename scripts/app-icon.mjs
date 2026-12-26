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
await browser.close()
