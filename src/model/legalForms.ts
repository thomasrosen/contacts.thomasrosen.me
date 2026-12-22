import type { YThing } from './schema'
import { ORG_DATE_LABELS } from './fields'
import { dateWithLabel, endedBy, propValue, val } from './ops'
import { parsePartialDate } from './period'

/*
 * Legal form of an organisation (prop `legalForm`). The value is an ELF code of ISO 20275 ("Entity
 * Legal Forms", kept by GLEIF, https://www.gleif.org/en/about-lei/iso-20275-entity-legal-forms-code-list,
 * here version 1.6 of 2026-02-19): one code per form and country, "9999" for no legal form of its own.
 * Only a choice of the ~3600 forms is offered; a form typed in by hand is kept as its text.
 * Nothing chosen means not known, which is not the same as "9999".
 *
 * Non-profit is a prop of its own (`nonprofit`: "1" yes, "0" no, missing: not known). In Germany it
 * is a tax status, not a legal form: a gGmbH is a GmbH (§ 4 GmbHG), so it is stored as GmbH +
 * non-profit and only shown as "gGmbH". (ELF also has SCE1 for gGmbH and YA01 for gAG; those are
 * not used, so there is one way to say it.)
 */

export const NO_LEGAL_FORM = '9999'

export type LegalForm = {
  code: string
  /** what is shown: the usual abbreviation, or the name if there is none */
  short: string
  /** the whole name, if `short` is an abbreviation */
  name?: string
  /** shown under the organisation's name when it is non-profit ("gGmbH"); never a choice of its own */
  nonprofitShort?: string
}
export type LegalFormGroup = { value: string; items: LegalForm[] }

const f = (code: string, short: string, name?: string, nonprofitShort?: string): LegalForm => ({ code, short, name, nonprofitShort })

export const LEGAL_FORMS: LegalFormGroup[] = [
  { value: 'Ohne', items: [f(NO_LEGAL_FORM, 'Keine Rechtsform', 'z. B. Initiative, Gruppe, Projekt')] },
  {
    value: 'Deutschland',
    items: [
      f('QZ3L', 'e. V.', 'Eingetragener Verein'),
      f('79H0', 'Nicht eingetragener Verein'),
      f('2HBR', 'GmbH', 'Gesellschaft mit beschränkter Haftung', 'gGmbH'),
      f('63KS', 'UG', 'Unternehmergesellschaft (haftungsbeschränkt)', 'gUG'),
      f('6QQB', 'AG', 'Aktiengesellschaft', 'gAG'),
      f('FR3V', 'GbR', 'Gesellschaft bürgerlichen Rechts'),
      f('PDNU', 'eGbR', 'Eingetragene Gesellschaft bürgerlichen Rechts'),
      f('OL20', 'e. K.', 'Einzelunternehmen, eingetragene Kaufleute'),
      f('40DB', 'OHG', 'Offene Handelsgesellschaft'),
      f('8Z6G', 'KG', 'Kommanditgesellschaft, auch GmbH & Co. KG'),
      f('T0YJ', 'KGaA', 'Kommanditgesellschaft auf Aktien'),
      f('8CM0', 'PartG', 'Partnerschaftsgesellschaft'),
      f('AZFE', 'eG', 'Eingetragene Genossenschaft'),
      f('SGST', 'SE', 'Europäische Aktiengesellschaft'),
      f('V2YH', 'Stiftung', 'Stiftung des privaten Rechts'),
      f('FEBD', 'Stiftung d. ö. R.', 'Stiftung des öffentlichen Rechts'),
      f('SQKS', 'KdöR', 'Körperschaft des öffentlichen Rechts'),
      f('XLWA', 'AöR', 'Anstalt des öffentlichen Rechts'),
    ],
  },
  {
    value: 'Österreich',
    items: [f('DX6Z', 'Verein'), f('AXSB', 'GmbH', 'Gesellschaft mit beschränkter Haftung'), f('BCSV', 'FlexKapG', 'Flexible Kapitalgesellschaft'), f('EQOV', 'AG', 'Aktiengesellschaft'), f('JTAV', 'OG', 'Offene Gesellschaft'), f('ONF1', 'KG', 'Kommanditgesellschaft'), f('8XDW', 'Genossenschaft'), f('E9OX', 'Gemeinnützige Stiftung')],
  },
  {
    value: 'Schweiz',
    items: [f('H781', 'Verein'), f('3EKS', 'GmbH', 'Gesellschaft mit beschränkter Haftung'), f('MVII', 'AG', 'Aktiengesellschaft'), f('QSI2', 'Genossenschaft'), f('2JZ4', 'Stiftung'), f('DP2E', 'Internationale Organisation')],
  },
  {
    value: 'Belgien',
    items: [f('V03J', 'AISBL', 'Association internationale sans but lucratif / IVZW'), f('W3WH', 'ASBL', 'Association sans but lucratif / VZW'), f('3W7E', 'SRL', 'Société à responsabilité limitée / BV'), f('R85P', 'SA', 'Société anonyme / NV'), f('ZUHK', 'FUP', 'Fondation d’utilité publique')],
  },
  { value: 'Luxemburg', items: [f('2JEI', 'ASBL', 'Association sans but lucratif'), f('DVXS', 'SARL', 'Société à responsabilité limitée'), f('5GGB', 'SA', 'Société anonyme'), f('V19Y', 'Fondation')] },
  { value: 'Niederlande', items: [f('33MN', 'Vereniging', 'Vereniging met volledige rechtsbevoegdheid'), f('V44D', 'Stichting'), f('54M6', 'B.V.', 'Besloten vennootschap'), f('B5PM', 'N.V.', 'Naamloze vennootschap')] },
  { value: 'Frankreich', items: [f('BEWI', 'Association déclarée'), f('6CHY', 'SAS', 'Société par actions simplifiée'), f('V9QP', 'SARL', 'Société à responsabilité limitée'), f('9T5S', 'Fondation')] },
  { value: 'Italien', items: [f('1TON', 'Associazione'), f('OV32', 'S.r.l.', 'Società a responsabilità limitata'), f('75WC', 'Fondazione'), f('PHMS', 'Cooperativa sociale')] },
  { value: 'Spanien', items: [f('A0J6', 'Asociación'), f('MDOL', 'Fundación'), f('1QU8', 'S. Coop.', 'Sociedad cooperativa')] },
  { value: 'Polen', items: [f('ZZKE', 'Stowarzyszenie'), f('96XK', 'Fundacja'), f('O7XB', 'Sp. z o.o.', 'Spółka z ograniczoną odpowiedzialnością')] },
  { value: 'Dänemark', items: [f('40R4', 'Forening'), f('H8VP', 'ApS', 'Anpartsselskab'), f('ZRPO', 'A/S', 'Aktieselskab')] },
  { value: 'Schweden', items: [f('XJHM', 'AB', 'Aktiebolag'), f('E9BI', 'Stiftelse')] },
  {
    value: 'Vereinigtes Königreich',
    items: [f('H0PO', 'Ltd', 'Private limited company'), f('4GJI', 'Ltd by guarantee', 'Private company limited by guarantee'), f('B6ES', 'PLC', 'Public limited company'), f('Z0EY', 'LLP', 'Limited liability partnership'), f('17R0', 'CIC', 'Community interest company'), f('7T8N', 'CIO', 'Charitable incorporated organisation'), f('TRWS', 'Unincorporated association')],
  },
  {
    // US forms belong to a state; the most common ones
    value: 'USA',
    items: [f('XTIQ', 'Corporation (Delaware)', 'Inc., Corp.'), f('HZEH', 'LLC (Delaware)', 'Limited liability company'), f('H1UM', 'Corporation (Kalifornien)', 'Inc., Corp.'), f('EI4J', 'LLC (Kalifornien)', 'Limited liability company'), f('K7YU', 'Nonprofit corporation (Kalifornien)', 'Public benefit'), f('PJ10', 'Corporation (New York)', 'Inc., Corp.'), f('SDX0', 'LLC (New York)', 'Limited liability company'), f('51RC', 'Nonprofit corporation (New York)')],
  },
]

const BY_CODE = new Map(LEGAL_FORMS.flatMap((g) => g.items.map((x) => [x.code, x] as const)))
export const legalFormByCode = (code: string) => BY_CODE.get(code)

/** "GmbH", "gGmbH" (GmbH + non-profit), or a form typed in by hand. */
export function legalFormLabel(value: string, nonprofit = false) {
  const form = BY_CODE.get(value)
  if (!form) return value
  return (nonprofit && form.nonprofitShort) || form.short
}

/** The line under an organisation's name: "gGmbH", "e. V. · aufgelöst 2021"; without anything known "Organisation". */
export function orgSubInfo(t: YThing | undefined) {
  const form = val(t, 'legalForm').trim()
  const what = !form ? 'Organisation' : form === NO_LEGAL_FORM ? 'Organisation ohne Rechtsform' : legalFormLabel(form, val(t, 'nonprofit') === '1')
  const dissolved = dateWithLabel(t, ORG_DATE_LABELS.dissolved)?.[1]
  const end = dissolved ? propValue(dissolved) : ''
  return endedBy(end) ? `${what} · aufgelöst ${parsePartialDate(end)?.y ?? ''}`.trim() : what
}

/** Stored values that are codes, as text (field history, backups). */
export function shownValue(key: unknown, value: string) {
  if (key === 'legalForm') return legalFormLabel(value)
  if (key === 'nonprofit') return value === '1' ? 'ja' : value === '0' ? 'nein' : value
  return value
}
