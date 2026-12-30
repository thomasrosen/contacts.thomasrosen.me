import type { YThing } from './schema'
import type * as Y from 'yjs'
import { setVal, val } from './ops'

/*
 * What a category is shown with: a symbol, a colour, both or nothing. As one text, so that lists, map and graph
 * can hand it on like any other: ":cake#ff8a00", ":cake", ":#ff8a00", an emoji that has no symbol, or ''.
 *
 * Kept as `icon` and `color` of the category ("none": taken away). Those that have neither yet show their `emoji`
 * as the symbol or the colour it stands for. It stays, for apps that are older than the symbols.
 */

const NONE = 'none'
/** #abc as #aabbcc; what is no colour is none. */
const hex6 = (color: string) => (/^#[\da-f]{6}$/i.test(color) ? color.toLowerCase() : /^#[\da-f]{3}$/i.test(color) ? `#${[...color.slice(1).toLowerCase()].map((c) => c + c).join('')}` : '')
export function markOf(icon: string, color: string) {
  const c = hex6(color)
  return icon || c ? `:${icon}${c}` : ''
}
export function readMark(mark: string | undefined): { icon: string; color: string; emoji: string } {
  const m = /^:([a-z0-9_]*)(#[0-9a-f]{6})?$/.exec(mark ?? '')
  return m ? { icon: m[1], color: m[2] ?? '', emoji: '' } : { icon: '', color: '', emoji: mark ?? '' }
}
/** A place that is nothing in particular. */
export const PIN = ':location_on'
/** A stop of a journey that is an event. */
export const EVENT_MARK = ':event#ff3b30'

/** Every emoji by the symbol that says the same. */
const SAME: Record<string, string> = {
  cake: '🍰🎂🧁🥧', bakery_dining: '🥐🍞🥖🥨🥯', cookie: '🍪🍩🍫🍬🍭', icecream: '🍦🍨🍧', local_cafe: '☕🍵🫖🧉', restaurant: '🍴🥄🔪', dinner_dining: '🍽🥘🍝🥗', local_pizza: '🍕', lunch_dining: '🍔🥪', fastfood: '🍟🌭', kebab_dining: '🥙🌯🌮🍢🍡', ramen_dining: '🍜🥡🥢', rice_bowl: '🍚🍛🍙🍱🍣', soup_kitchen: '🍲🫕🥣', skillet: '🍳', outdoor_grill: '🍖🥩🍗', chef_hat: '🧑‍🍳👨‍🍳👩‍🍳', egg: '🥚', nutrition: '🍎🍏🍐🍊🍋🍌🍉🍇🍓🫐🍒🍑🥝🍍🥭', grocery: '🥕🥦🥬🥒🍅🌽🥔🧅🧄🧺', local_bar: '🍹🍸🍾🥂', wine_bar: '🍷', sports_bar: '🍺🍻', local_drink: '🥤🥛🧃🧋🥃',
  nightlife: '🪩💃🕺', celebration: '🎉🎊🥳🎈', festival: '🎪', attractions: '🎡🎢🎠', theater_comedy: '🎭', movie: '🍿🎬🎥🎞📽🎦', music_note: '🎵🎶🎼🎸🎻🎺🎷🥁', piano: '🎹', mic: '🎤🎙', headphones: '🎧', museum: '🏺🗿', palette: '🎨', image: '🖼🏞🌅', account_balance: '🗽🏛🏦', castle: '🏰🏯', photo_camera: '📷📸', local_library: '📚', casino: '🎲🎰', playing_cards: '🃏🎴♠♥♦♣', sports_esports: '🎮🕹👾', church: '⛪✝', mosque: '🕌☪', synagogue: '🕍✡', temple_buddhist: '🛕⛩☸',
  park: '🌳', forest: '🌲🎄🏕', nature: '🌴🎋', eco: '🌿🍃🍀☘🍂🍁♻', potted_plant: '🪴🌵', local_florist: '🌸🌺🌻🌼🌷🌹💐🪷', grass: '🌾', psychiatry: '🌱', landscape: '⛰🏔🗻🌄🌋', beach_access: '🏖⛱🏝☂', waves: '🌊', water_drop: '💧💦🩸', sunny: '☀🌞🔆', partly_cloudy_day: '🌤⛅🌥🌦', cloud: '☁🌫', rainy: '🌧⛈☔', ac_unit: '❄☃⛄🥶', bedtime: '🌙🌛🌜🌚🌑😴💤', star_shine: '✨💫🪄', looks: '🌈🏳️‍🌈🏳️‍⚧️', local_fire_department: '🔥🚒', pets: '🐾🐶🐕🐱🐈🐺🦊🐻', cruelty_free: '🐰🐇', raven: '🐦🐤🐔🦉🦆🦅🪶', bug_report: '🐛🐞🐜🐝🦋', agriculture: '🚜🐄🐷🐖🐎🐴',
  trophy: '🏆🥇🥈🥉🏅🎖', sports_soccer: '⚽', sports_basketball: '🏀', sports_volleyball: '🏐', sports_tennis: '🎾🏓🏸', fitness_center: '🏋💪', self_improvement: '🧘', directions_run: '🏃👟', hiking: '🥾🚶🎒', pedal_bike: '🚲🚴', skateboarding: '🛹🛼', pool: '🏊🩱', surfing: '🏄', sailing: '⛵', kayaking: '🛶🚣', downhill_skiing: '⛷🎿🏂', golf_course: '⛳🏌', toys: '🧸🪀', extension: '🧩', brush: '🖌🖍', camping: '⛺',
  shopping_bag: '🛍', shopping_cart: '🛒', storefront: '🏪🏬', checkroom: '👗👚👔👕', styler: '🧥👖', diamond: '💎💍', redeem: '🎁', content_cut: '✂💇💈', spa: '💆🧖♨', medical_services: '⛑🩹👨‍⚕️👩‍⚕️🧑‍⚕️', local_hospital: '🏥🚑', local_pharmacy: '💊⚕', stethoscope: '🩺', dentistry: '🦷', psychology: '🧠', vaccines: '💉', payments: '💵💶💷💰💸🤑', savings: '🐖', credit_card: '💳',
  home: '🏠🏡', cottage: '🛖🏘', apartment: '🏢', location_city: '🏙🌆🌇🌃', chair: '🛋🪑', bed: '🛏', light: '🏮', bathtub: '🛁🚿', key: '🔑🗝', work: '💼👔', laptop_mac: '💻🖥⌨', factory: '🏭', handyman: '🛠🧰', construction: '⚒🏗👷🚧', build: '🔧🔨🪛🔩⚙', school: '🎓🏫', science: '🧪🔬⚗', balance: '⚖', smart_toy: '🤖',
  location_on: '📍📌', map: '🗺', footprint: '👣', flag: '🚩🏁🏳', signpost: '🪧', explore: '🧭', public: '🌍🌎🌏🌐', luggage: '🧳', hotel: '🏨🛌', train: '🚂🚆🚄🚅🚉🚃', tram: '🚊🚋', subway: '🚇', directions_bus: '🚌🚍🚎', directions_car: '🚗🚕🚙🏎', flight: '✈🛫🛬', directions_boat: '🚢⛴🛳🚤⚓', rocket_launch: '🚀🛸', local_gas_station: '⛽', local_parking: '🅿', wc: '🚻🚽🚾',
  person: '👤🧍🧑👨👩🙋', group: '👥👫👬👭💑', groups: '🧑‍🤝‍🧑', diversity_3: '🫂', handshake: '🤝', volunteer_activism: '🤲🫶', family_restroom: '👪👨‍👩‍👧👨‍👩‍👦', child_care: '👶🍼🧒', stroller: '🚼', elderly: '👴👵🧓', deceased: '🕊⚰🪦🥀⚱', candle: '🕯', favorite: '❤💖💕💗💓💞💘💝💜💙💚💛🧡🖤🤍🤎😍🥰', mood: '😀😃😄😁😊🙂😎😂🤣', sentiment_dissatisfied: '😢😭😞🙁☹😕', thumb_up: '👍👌', thumb_down: '👎',
  description: '📄📃📝', article: '📑', receipt_long: '🧾', book_2: '📔📕📗📘📙📓📒', menu_book: '📖', history_edu: '📜✒🖋✍', newspaper: '📰🗞', sticky_note_2: '🗒', mail: '✉📧📨📩💌📬📮', package_2: '📦', call: '📞☎', voicemail: '➿', mobile: '📱📲', chat: '💬🗨💭', campaign: '📣📢', videocam: '📹📼', tv: '📺', radio: '📻', event: '📅📆🗓', schedule: '⏰🕐⌚⏱⏳⌛🕰', folder: '📁📂🗂',
  star: '⭐🌟🤩', bookmark: '🔖', label: '🏷', lightbulb: '💡', bolt: '⚡', question_mark: '❔❓🤔', priority_high: '❗❕‼', warning: '⚠', block: '⛔🚫🛑', check_circle: '✅☑✔', cancel: '❌✖❎', lock: '🔒🔐', visibility: '👁👀', link: '🔗⛓',
}
/** These only ever stood for a colour. */
const COLOURS: Record<string, string> = { '🔴': '#ff3b30', '🟥': '#ff3b30', '🟠': '#ff9500', '🟧': '#ff9500', '🟡': '#ffcc00', '🟨': '#ffcc00', '🟢': '#34c759', '🟩': '#34c759', '🔵': '#007aff', '🟦': '#007aff', '🟣': '#af52de', '🟪': '#af52de', '🩷': '#ff6ea9', '🟤': '#a2703f', '🟫': '#a2703f', '⚫': '#1c1c1e', '⬛': '#1c1c1e', '⚪': '#ffffff', '⬜': '#ffffff', '🩶': '#8e8e93' }

/** Whether it is drawn coloured or as text makes no difference here, nor does the colour of skin. */
const plain = (emoji: string) => emoji.replace(/[\u{fe0e}\u{fe0f}\u{1f3fb}-\u{1f3ff}]/gu, '')
let known: Map<string, string> | undefined
function byEmoji(emoji: string): string {
  if (!known) {
    const parts = new Intl.Segmenter('en', { granularity: 'grapheme' })
    known = new Map(Object.entries(COLOURS).map(([e, colour]) => [e, markOf('', colour)]))
    for (const [icon, all] of Object.entries(SAME)) for (const { segment } of parts.segment(all)) if (!known.has(plain(segment))) known.set(plain(segment), markOf(icon, ''))
  }
  return known.get(plain(emoji)) ?? emoji
}

/** Those the app came with, whose emoji says something else than their name. */
const BETTER: Record<string, [emoji: string, icon: string]> = { 'org-category-museum': ['🖼️', 'museum'], 'org-category-theater': ['✨', 'theater_comedy'] }

/** What a category is shown with. */
export function categoryMark(id: string, t: YThing | undefined): string {
  if (!t) return ''
  const icon = val(t, 'icon').trim(), color = val(t, 'color').trim(), emoji = val(t, 'emoji').trim()
  const better = BETTER[id], own = better && plain(better[0]) === plain(emoji) ? markOf(better[1], '') : emoji && byEmoji(emoji)
  const from = readMark(own)
  const shown = markOf(icon === NONE ? '' : icon || from.icon, color === NONE ? '' : color || from.color)
  return shown || (icon === NONE ? '' : from.emoji)
}

/** Gives it a symbol or a colour; '' takes that away, also where only the emoji stood for it. */
export function setMark(doc: Y.Doc, user: string, t: YThing, to: { icon?: string; color?: string }) {
  if (to.icon !== undefined) setVal(doc, user, t, 'icon', to.icon || NONE)
  if (to.color !== undefined) setVal(doc, user, t, 'color', to.color || NONE)
}
/** An emoji from an app or an assistant that knows nothing else: its symbol takes the place of the one before. */
export function setEmoji(doc: Y.Doc, user: string, t: YThing, emoji: string) {
  setVal(doc, user, t, 'emoji', emoji)
  for (const key of ['icon', 'color']) if (val(t, key)) setVal(doc, user, t, key, '')
}
