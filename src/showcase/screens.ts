import { tr } from '@/i18n'
/** The views of the app by the name in `?screen=…`; how each is opened stands in screen.tsx. */
export const SCREEN_NAMES: Record<string, string> = {
  kontakte: tr('showcase.screen-contacts'), person: tr('showcase.screen-person'), organisation: tr('showcase.screen-org'), termin: tr('showcase.screen-event'), bearbeiten: tr('showcase.screen-edit'), netzwerk: tr('showcase.screen-network'), karte: tr('showcase.screen-map'), stammbaum: tr('showcase.screen-family-tree'), organigramm: tr('showcase.screen-org-chart'),
  kalender: tr('showcase.screen-calendar'), termine: tr('showcase.screen-events'), rueckblick: tr('showcase.screen-past'), fotos: tr('showcase.screen-photos'), alben: tr('showcase.screen-albums'), foto: tr('showcase.screen-photo'), dokumente: tr('showcase.screen-documents'), dokument: tr('showcase.screen-document'), tabelle: tr('common.table'), aufnahme: tr('common.recording'), fakten: tr('showcase.screen-facts'), themen: tr('showcase.screen-topics'), thema: tr('showcase.screen-topic'), statistik: tr('showcase.screen-statistics'), suche: tr('showcase.screen-search'), anmelden: tr('showcase.screen-sign-in'),
}
