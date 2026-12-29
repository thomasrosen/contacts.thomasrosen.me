import { isPicture, type Media } from './media'

/*
 * Which pictures are screenshots, without looking at them: the file says so, its name does, or it is a
 * PNG exactly as big as the screen of an iPhone or iPad. All others are found by what they look like
 * (photoLook.ts).
 */

/** Names phones and computers give them, in the languages of most people. */
const NAMED = /screen[\s_-]?shot|screen[\s_-]?capture|bildschirmfoto|bildschirmaufnahme|capture[\s_-]d.[ée]cran|captura[\s_-]de[\s_-](pantalla|tela)|schermata|schermafbeelding|sk[äa]rmavbild|sk[æa]rmbillede|zrzut[\s_-]ekranu|снимок[\s_-]экрана|ekran[\s_-]?resmi|截屏|截图|屏幕快照|螢幕截圖|スクリーンショット|스크린샷|لقطة[\s_-]شاشة/i

/** iPhone and iPad, upright, in pixels. */
const SCREENS = new Set(
  '640x960 640x1136 750x1334 828x1792 1080x2340 1125x2436 1170x2532 1179x2556 1206x2622 1242x2208 1242x2688 1260x2736 1284x2778 1290x2796 1320x2868 1488x2266 1536x2048 1620x2160 1640x2360 1668x2224 1668x2388 1668x2420 2048x2732 2064x2752'.split(' '),
)
const isScreen = (w = 0, h = 0) => SCREENS.has(`${Math.min(w, h)}x${Math.max(w, h)}`)

export const isShot = (m: Media) =>
  isPicture(m) && !m.props.camera && (!!m.props.shot || [m.name, ...(m.props.copies ?? []).map((c) => c.name)].some((name) => NAMED.test(name.normalize('NFC'))) || ((m.mime === 'image/png' || /\.png$/i.test(m.name)) && isScreen(m.w, m.h)))
