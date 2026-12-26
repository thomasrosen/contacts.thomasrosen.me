import { de, enGB } from 'react-day-picker/locale'
import { baseOf, locale } from './locale'

/** What the small calendar for choosing a day needs; a further language is added here. */
export const DAY_PICKER = { de, en: enGB }[baseOf(locale)] ?? enGB
