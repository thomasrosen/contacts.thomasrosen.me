import { Languages } from '@/components/icons'
import { MenuGroup, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { tr } from '@/i18n'
import { autoDates, autoLocale, chooseDates, chooseLocale, chosenDates, chosenLocale, DATE_STYLES, locale, LOCALES, type DateStyle } from '@/i18n/locale'

/** "Deutsch", "Français": every language by its own name; the country only where there are two of a kind. */
const ownName = (tag: string) => {
  const name = new Intl.DisplayNames([tag], { type: 'language' }).of(LOCALES.filter((l) => l.split('-')[0] === tag.split('-')[0]).length > 1 ? tag : tag.split('-')[0]) ?? tag
  // "français", "čeština": alone in a list it begins with a capital
  return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1)
}
const EXAMPLES: Record<DateStyle, string> = { 'de-DE': '24.12.2026', 'en-GB': '24/12/2026', iso: '2026-12-24' }
const NAMES: Record<DateStyle, string> = { 'de-DE': tr('languageSettings.dates-dots'), 'en-GB': tr('languageSettings.dates-slashes'), iso: 'ISO 8601' }

const Note = ({ children }: { children: string }) => <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{children}</span>

/** Which language the app is in and how it writes dates; both are kept on this device. */
export function LanguageItem() {
  return (
    <MenuSub>
      <MenuSubTrigger>
        <Languages /> {tr('languageSettings.title')}
      </MenuSubTrigger>
      <MenuSubContent className="w-64">
        <MenuGroup>
          <MenuLabel>{tr('common.language')}</MenuLabel>
          <MenuRadioGroup value={chosenLocale()} onValueChange={(v: string) => chooseLocale(v)}>
            <MenuRadioItem value="">
              {tr('languageSettings.automatic')} <Note>{ownName(autoLocale())}</Note>
            </MenuRadioItem>
            {LOCALES.map((l) => (
              <MenuRadioItem key={l} value={l} lang={l}>
                {ownName(l)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuLabel>{tr('languageSettings.dates')}</MenuLabel>
          <MenuRadioGroup value={chosenDates()} onValueChange={(v: string) => chooseDates(v)}>
            <MenuRadioItem value="">
              {tr('languageSettings.automatic')} <Note>{EXAMPLES[autoDates(locale)]}</Note>
            </MenuRadioItem>
            {DATE_STYLES.map((s) => (
              <MenuRadioItem key={s} value={s}>
                {NAMES[s]} <Note>{EXAMPLES[s]}</Note>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuSubContent>
    </MenuSub>
  )
}
