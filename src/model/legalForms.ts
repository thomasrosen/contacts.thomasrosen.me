import { countryCodeOf, countryName } from './address'
import { FIRST_LOCALE, locale } from '../i18n/locale'
import { known, tr } from '../i18n'
import type { YThing } from './schema'
import { ORG_DATE_LABELS } from './fields'
import { dateWithLabel, endedBy, isDepartment, propValue, val } from './ops'
import { parsePartialDate } from './period'

/*
 * Legal form of an organisation (prop `legalForm`). The value is an ELF code of ISO 20275 ("Entity
 * Legal Forms", kept by GLEIF, https://www.gleif.org/en/about-lei/iso-20275-entity-legal-forms-code-list,
 * here version 1.6 of 2026-02-19): one code per form and country, "9999" for no legal form of its own.
 * Offered are all German forms and the common ones of the other European countries and some US states,
 * not all ~3400 (most are special cases like "SCP de notaires"); one typed in by hand is kept as its text.
 * Nothing chosen means not known, which is not the same as "9999".
 *
 * Non-profit is a prop of its own (`nonprofit`: "1" yes, "0" no, missing: not known). In Germany it
 * is a tax status, not a legal form: a gGmbH is a GmbH (§ 4 GmbHG; BGH, 28.4.2020, II ZB 13/19: the "g"
 * does not stand for a form of its own), so it is stored as GmbH + non-profit and only shown as "gGmbH". (ELF also has SCE1 for gGmbH and YA01 for gAG; those are
 * not used, so there is one way to say it.)
 */

export const NO_LEGAL_FORM = '9999'

export type LegalForm = {
  code: string
  /** what is shown: the usual abbreviation, or the name if there is none */
  short: string
  /** the line below it: the whole name, for other languages with what it is in German */
  name: string
  /** shown under the organisation's name when it is non-profit ("gGmbH"); never a choice of its own */
  nonprofitShort?: string
}
export type LegalFormGroup = { value: string; items: LegalForm[] }

const f = (code: string, short: string, name: string, nonprofitShort?: string): LegalForm => ({ code, short, name, nonprofitShort })

const FORMS: LegalFormGroup[] = [
  { value: 'Ohne', items: [f(NO_LEGAL_FORM, 'Keine Rechtsform', 'z. B. Initiative, Gruppe, Projekt')] },
  {
    value: 'Deutschland',
    items: [
      f('QZ3L', 'e. V.', 'Eingetragener Verein'),
      f('79H0', 'Verein', 'Nicht eingetragener Verein (ohne Rechtspersönlichkeit)'),
      f('2HBR', 'GmbH', 'Gesellschaft mit beschränkter Haftung', 'gGmbH'),
      f('63KS', 'UG', 'Unternehmergesellschaft (haftungsbeschränkt)', 'gUG'),
      f('6QQB', 'AG', 'Aktiengesellschaft', 'gAG'),
      f('FR3V', 'GbR', 'Gesellschaft bürgerlichen Rechts'),
      f('PDNU', 'eGbR', 'Eingetragene Gesellschaft bürgerlichen Rechts'),
      f('OL20', 'e. K.', 'Einzelunternehmen, eingetragene Kaufleute'),
      f('40DB', 'OHG', 'Offene Handelsgesellschaft, auch GmbH & Co. OHG'),
      f('8Z6G', 'KG', 'Kommanditgesellschaft, auch GmbH & Co. KG'),
      f('T0YJ', 'KGaA', 'Kommanditgesellschaft auf Aktien'),
      f('8CM0', 'PartG', 'Partnerschaftsgesellschaft'),
      f('2YZO', 'PartG mbB', 'Partnerschaftsgesellschaft mit beschränkter Berufshaftung'),
      f('AZFE', 'eG', 'Eingetragene Genossenschaft'),
      f('US8E', 'Genossenschaft', 'Genossenschaft ohne Eintragung'),
      f('V2YH', 'Stiftung', 'Stiftung des privaten Rechts'),
      f('FEBD', 'Stiftung d. ö. R.', 'Stiftung des öffentlichen Rechts'),
      f('YJ4C', 'Kirchliche Stiftung', 'Kirchliche Stiftung des öffentlichen Rechts'),
      f('SQKS', 'KdöR', 'Körperschaft des öffentlichen Rechts'),
      f('XLWA', 'AöR', 'Anstalt des öffentlichen Rechts'),
      f('SGST', 'SE', 'Europäische Aktiengesellschaft'),
      f('SUA1', 'SCE', 'Europäische Genossenschaft'),
      f('JNDX', 'EWIV', 'Europäische wirtschaftliche Interessenvereinigung'),
      f('13AV', 'VVaG', 'Versicherungsverein auf Gegenseitigkeit'),
      f('7J3S', 'Wirtschaftlicher Verein', 'Verein mit wirtschaftlichem Zweck, staatlich verliehen'),
      f('D40E', 'Verein alten Rechts', 'Verein aus der Zeit vor 1900'),
      f('9JGX', 'Landesinnungsverband', 'Zusammenschluss von Handwerksinnungen eines Landes'),
      f('JMVF', 'InvAG', 'Investmentaktiengesellschaft'),
      f('AMKW', 'REIT-AG', 'Immobilien-Aktiengesellschaft mit börsennotierten Anteilen'),
    ],
  },
  {
    value: 'Österreich',
    items: [
      f('DX6Z', 'Verein', 'Verein nach dem Vereinsgesetz'),
      f('AXSB', 'GmbH', 'Gesellschaft mit beschränkter Haftung'),
      f('BCSV', 'FlexKapG', 'Flexible Kapitalgesellschaft'),
      f('EQOV', 'AG', 'Aktiengesellschaft'),
      f('UI81', 'GesbR', 'Gesellschaft bürgerlichen Rechts'),
      f('JTAV', 'OG', 'Offene Gesellschaft'),
      f('ONF1', 'KG', 'Kommanditgesellschaft'),
      f('ECWU', 'EU', 'Einzelunternehmen'),
      f('8XDW', 'Genossenschaft', 'Eingetragene Genossenschaft'),
      f('E9OX', 'Gemeinnützige Stiftung', 'Stiftung mit gemeinnützigem Zweck'),
      f('5WWO', 'Privatstiftung', 'Stiftung nach dem Privatstiftungsgesetz'),
      f('JJYT', 'KöR', 'Körperschaft öffentlichen Rechts'),
      f('O65B', 'SE', 'Europäische Gesellschaft'),
    ],
  },
  {
    value: 'Schweiz',
    items: [
      f('H781', 'Verein', 'Verein nach dem Zivilgesetzbuch'),
      f('3EKS', 'GmbH', 'Gesellschaft mit beschränkter Haftung (Sàrl, Sagl)'),
      f('MVII', 'AG', 'Aktiengesellschaft (SA)'),
      f('QSI2', 'Genossenschaft', 'Société coopérative, Società cooperativa'),
      f('2JZ4', 'Stiftung', 'Fondation, Fondazione'),
      f('2B81', 'Einfache Gesellschaft', 'Société simple, Società semplice'),
      f('MRSY', 'KlG', 'Kollektivgesellschaft'),
      f('CQMY', 'KmG', 'Kommanditgesellschaft'),
      f('AZA0', 'Einzelunternehmen', 'Einzelfirma, Entreprise individuelle'),
      f('DP2E', 'Internationale Organisation', 'Zwischenstaatliche Organisation mit Sitz in der Schweiz'),
      f('7MNN', 'Institut d. ö. R.', 'Institut des öffentlichen Rechts'),
      f('E0NE', 'KdöR', 'Öffentlich-rechtliche Körperschaft (Verwaltung)'),
    ],
  },
  {
    value: 'Liechtenstein',
    items: [
      f('32HC', 'e. V.', 'Verein'),
      f('Y8LH', 'GmbH', 'Gesellschaft mit beschränkter Haftung'),
      f('7RRP', 'AG', 'Aktiengesellschaft'),
      f('BSZ8', 'Stiftung', 'Privatrechtliche oder gemeinnützige Stiftung'),
      f('TMU1', 'Anstalt', 'Privatrechtliche Anstalt'),
      f('IF49', 'eG', 'Genossenschaft'),
    ],
  },
  {
    value: 'Belgien',
    items: [
      f('V03J', 'AISBL', 'Association internationale sans but lucratif / IVZW (internationaler Verein ohne Gewinnzweck)'),
      f('W3WH', 'ASBL', 'Association sans but lucratif / VZW (Verein ohne Gewinnzweck)'),
      f('3W7E', 'SRL', 'Société à responsabilité limitée / BV (GmbH)'),
      f('R85P', 'SA', 'Société anonyme / NV (Aktiengesellschaft)'),
      f('28FE', 'SC', 'Société coopérative / CV (Genossenschaft)'),
      f('ZUHK', 'FUP', 'Fondation d’utilité publique / SON (gemeinnützige Stiftung)'),
      f('Y1Q4', 'Fondation privée', 'Private stichting (Privatstiftung)'),
      f('CFH5', 'Association de fait', 'Société ou association sans personnalité juridique (Verein ohne Rechtspersönlichkeit)'),
      f('UW1Y', 'SNC', 'Société en nom collectif / VOF (offene Handelsgesellschaft)'),
      f('MQH3', 'SComm', 'Société en commandite / CommV (Kommanditgesellschaft)'),
      f('3N94', 'EPP', 'Entreprise personne physique (Einzelunternehmen)'),
      f('36KV', 'SE', 'Société européenne (Europäische Gesellschaft)'),
    ],
  },
  {
    value: 'Luxemburg',
    items: [
      f('2JEI', 'ASBL', 'Association sans but lucratif (Verein ohne Gewinnzweck)'),
      f('V19Y', 'Fondation', 'Stiftung'),
      f('DVXS', 'SARL', 'Société à responsabilité limitée (GmbH)'),
      f('EUT4', 'SARL-S', 'Société à responsabilité limitée simplifiée (vereinfachte GmbH)'),
      f('5GGB', 'SA', 'Société anonyme (Aktiengesellschaft)'),
      f('HHR4', 'SAS', 'Société par actions simplifiée (vereinfachte Aktiengesellschaft)'),
      f('V5OS', 'SC', 'Société coopérative (Genossenschaft)'),
      f('2IGL', 'EI', 'Entreprise individuelle (Einzelunternehmen)'),
    ],
  },
  {
    value: 'Niederlande',
    items: [
      f('33MN', 'Vereniging', 'Vereniging met volledige rechtsbevoegdheid (Verein mit voller Rechtsfähigkeit)'),
      f('8VFX', 'Informele vereniging', 'Vereniging met beperkte rechtsbevoegdheid (Verein mit beschränkter Rechtsfähigkeit)'),
      f('V44D', 'Stichting', 'Stiftung'),
      f('54M6', 'B.V.', 'Besloten vennootschap (GmbH)'),
      f('B5PM', 'N.V.', 'Naamloze vennootschap (Aktiengesellschaft)'),
      f('NFFH', 'Coöperatie', 'Genossenschaft'),
      f('62Y3', 'VOF', 'Vennootschap onder firma (offene Handelsgesellschaft)'),
      f('CODH', 'CV', 'Commanditaire vennootschap (Kommanditgesellschaft)'),
      f('9AAK', 'Maatschap', 'Partnerschaft von Selbstständigen'),
      f('4QXM', 'Eenmanszaak', 'Einzelunternehmen'),
      f('A0W7', 'Publiekrechtelijke rechtspersoon', 'Juristische Person des öffentlichen Rechts'),
    ],
  },
  {
    value: 'Frankreich',
    items: [
      f('BEWI', 'Association déclarée', 'Eingetragener Verein (loi 1901)'),
      f('XH8C', 'ARUP', 'Association reconnue d’utilité publique (als gemeinnützig anerkannter Verein)'),
      f('491H', 'Association non déclarée', 'Nicht eingetragener Verein'),
      f('HF2L', 'Association de droit local', 'Verein nach dem Recht von Elsass und Moselle'),
      f('9T5S', 'Fondation', 'Stiftung'),
      f('6CHY', 'SAS', 'Société par actions simplifiée (vereinfachte Aktiengesellschaft)'),
      f('V9QP', 'SARL', 'Société à responsabilité limitée (GmbH)'),
      f('QVPB', 'SA', 'Société anonyme (Aktiengesellschaft)'),
      f('V1Z5', 'SCOP', 'SARL coopérative de production (Produktionsgenossenschaft)'),
      f('H1U2', 'SNC', 'Société en nom collectif (offene Handelsgesellschaft)'),
      f('FY0F', 'SCI', 'Société civile immobilière (Immobiliengesellschaft)'),
      f('R0B6', 'GIE', 'Groupement d’intérêt économique (wirtschaftliche Interessenvereinigung)'),
      f('ZY9X', 'EI', 'Entrepreneur individuel (Einzelunternehmen)'),
      f('1GNM', 'Syndicat de salariés', 'Gewerkschaft'),
      f('FKG2', 'Organisation internationale', 'Zwischenstaatliche Organisation'),
    ],
  },
  {
    value: 'Italien',
    items: [
      f('1TON', 'Associazione', 'Verein'),
      f('75WC', 'Fondazione', 'Stiftung'),
      f('PHMS', 'Cooperativa sociale', 'Sozialgenossenschaft'),
      f('QRZJ', 'Soc. coop.', 'Società cooperativa (Genossenschaft)'),
      f('OV32', 'S.r.l.', 'Società a responsabilità limitata (GmbH)'),
      f('8GU1', 'S.r.l.s.', 'Società a responsabilità limitata semplificata (vereinfachte GmbH)'),
      f('P418', 'S.p.A.', 'Società per azioni (Aktiengesellschaft)'),
      f('T2X1', 'S.n.c.', 'Società in nome collettivo (offene Handelsgesellschaft)'),
      f('CGSO', 'S.a.s.', 'Società in accomandita semplice (Kommanditgesellschaft)'),
      f('LHBB', 'Impresa individuale', 'Einzelunternehmen'),
    ],
  },
  {
    value: 'Spanien',
    items: [
      f('A0J6', 'Asociación', 'Verein'),
      f('MDOL', 'Fundación', 'Stiftung'),
      f('1QU8', 'S. Coop.', 'Sociedad cooperativa (Genossenschaft)'),
      f('DP3Q', 'S.L.', 'Sociedad de responsabilidad limitada (GmbH)'),
      f('R6UT', 'S.L.U.', 'Sociedad limitada unipersonal (Ein-Personen-GmbH)'),
      f('5RDO', 'S.A.', 'Sociedad anónima (Aktiengesellschaft)'),
      f('2W1A', 'S.C.', 'Sociedad civil (Gesellschaft bürgerlichen Rechts)'),
      f('1SL4', 'Empresario individual', 'Einzelunternehmen'),
    ],
  },
  {
    value: 'Portugal',
    items: [
      f('ALPT', 'Associação', 'Verein'),
      f('Z0NE', 'Fundação', 'Stiftung'),
      f('1HGD', 'Cooperativa', 'Genossenschaft'),
      f('USOG', 'Lda.', 'Sociedade por quotas (GmbH)'),
      f('VF4C', 'Unipessoal Lda.', 'Sociedade unipessoal por quotas (Ein-Personen-GmbH)'),
      f('DFE5', 'S.A.', 'Sociedade anónima (Aktiengesellschaft)'),
    ],
  },
  {
    value: 'Vereinigtes Königreich',
    items: [
      f('H0PO', 'Ltd', 'Private limited company (GmbH)'),
      f('4GJI', 'Ltd by guarantee', 'Private company limited by guarantee (ohne Anteile, oft gemeinnützig)'),
      f('B6ES', 'PLC', 'Public limited company (Aktiengesellschaft)'),
      f('Z0EY', 'LLP', 'Limited liability partnership (Partnerschaft mit beschränkter Haftung)'),
      f('ID30', 'LP', 'Limited partnership (Kommanditgesellschaft)'),
      f('17R0', 'CIC', 'Community interest company (Gesellschaft für das Gemeinwohl)'),
      f('7T8N', 'CIO', 'Charitable incorporated organisation (gemeinnützige Körperschaft)'),
      f('STX7', 'SCIO', 'Scottish charitable incorporated organisation (gemeinnützige Körperschaft, Schottland)'),
      f('IYXU', 'BenCom', 'Community benefit society (Genossenschaft für das Gemeinwohl)'),
      f('ZZGG', 'Co-op', 'Co-operative society (Genossenschaft)'),
      f('TRWS', 'Unincorporated association', 'Verein ohne Rechtspersönlichkeit'),
      f('9B78', 'Royal charter company', 'Körperschaft durch königliche Urkunde'),
    ],
  },
  {
    value: 'Irland',
    items: [
      f('C58S', 'CLG', 'Company limited by guarantee (ohne Anteile, oft gemeinnützig)'),
      f('MNQ7', 'Ltd', 'Private company limited by shares (GmbH)'),
      f('LGWG', 'DAC', 'Designated activity company (GmbH mit festgelegtem Zweck)'),
      f('VYAX', 'PLC', 'Public limited company (Aktiengesellschaft)'),
      f('ZJS8', 'I&PS', 'Industrial and provident society (Genossenschaft)'),
    ],
  },
  {
    value: 'Dänemark',
    items: [
      f('40R4', 'Forening', 'Verein'),
      f('D4PU', 'Frivillig forening', 'Ehrenamtlicher Verein'),
      f('1MWR', 'Fond', 'Stiftung'),
      f('H8VP', 'ApS', 'Anpartsselskab (GmbH)'),
      f('ZRPO', 'A/S', 'Aktieselskab (Aktiengesellschaft)'),
      f('7WRN', 'I/S', 'Interessentskab (offene Handelsgesellschaft)'),
      f('NUL8', 'K/S', 'Kommanditselskab (Kommanditgesellschaft)'),
      f('PZ6Y', 'A.M.B.A.', 'Andelsselskab med begrænset ansvar (Genossenschaft)'),
      f('FUKI', 'Enkeltmandsvirksomhed', 'Einzelunternehmen'),
    ],
  },
  {
    value: 'Schweden',
    items: [
      f('1TN0', 'Ideell förening', 'Ideeller Verein'),
      f('C61P', 'Ek. för.', 'Ekonomisk förening (Genossenschaft)'),
      f('E9BI', 'Stiftelse', 'Stiftung'),
      f('XJHM', 'AB', 'Aktiebolag (Aktiengesellschaft)'),
      f('BEAY', 'HB', 'Handelsbolag (offene Handelsgesellschaft)'),
      f('CX05', 'KB', 'Kommanditbolag (Kommanditgesellschaft)'),
    ],
  },
  {
    value: 'Norwegen',
    items: [
      f('FSBD', 'Forening', 'Verein'),
      f('3C7U', 'Stiftelse', 'Stiftung'),
      f('YI42', 'AS', 'Aksjeselskap (GmbH)'),
      f('IQGE', 'ASA', 'Allmennaksjeselskap (börsenfähige Aktiengesellschaft)'),
      f('K5P8', 'SA', 'Samvirkeforetak (Genossenschaft)'),
      f('326Y', 'ANS', 'Ansvarlig selskap (offene Handelsgesellschaft)'),
      f('EXD7', 'ENK', 'Enkeltpersonforetak (Einzelunternehmen)'),
    ],
  },
  {
    value: 'Finnland',
    items: [
      f('UXEW', 'Ry', 'Aatteellinen yhdistys (ideeller Verein)'),
      f('YK5G', 'Sr', 'Säätiö (Stiftung)'),
      f('DKUW', 'Oy', 'Osakeyhtiö (GmbH oder nicht börsennotierte AG)'),
      f('K6VE', 'Oyj', 'Julkinen osakeyhtiö (börsenfähige Aktiengesellschaft)'),
      f('EE90', 'Osk', 'Osuuskunta (Genossenschaft)'),
      f('HEOB', 'Ky', 'Kommandiittiyhtiö (Kommanditgesellschaft)'),
      f('PPMX', 'Ay', 'Avoin yhtiö (offene Handelsgesellschaft)'),
      f('K09E', 'Tmi', 'Yksityinen elinkeinonharjoittaja (Einzelunternehmen)'),
    ],
  },
  {
    value: 'Island',
    items: [
      f('M8SS', 'ehf.', 'Einkahlutafélag (GmbH)'),
      f('E4KB', 'hf.', 'Hlutafélag (Aktiengesellschaft)'),
      f('8T79', 'slf.', 'Samlagsfélag (Kommanditgesellschaft)'),
    ],
  },
  {
    value: 'Polen',
    items: [
      f('ZZKE', 'Stowarzyszenie', 'Verein'),
      f('96XK', 'Fundacja', 'Stiftung'),
      f('O7XB', 'Sp. z o.o.', 'Spółka z ograniczoną odpowiedzialnością (GmbH)'),
      f('FJ0E', 'S.A.', 'Spółka akcyjna (Aktiengesellschaft)'),
      f('B21W', 'P.S.A.', 'Prosta spółka akcyjna (einfache Aktiengesellschaft)'),
      f('8TOF', 'Spółdzielnia', 'Genossenschaft'),
      f('629I', 'Sp. j.', 'Spółka jawna (offene Handelsgesellschaft)'),
      f('BSJT', 'Sp. k.', 'Spółka komandytowa (Kommanditgesellschaft)'),
      f('YLZL', 'S.c.', 'Spółka cywilna (Gesellschaft bürgerlichen Rechts)'),
      f('HOT8', 'Partia polityczna', 'Politische Partei'),
    ],
  },
  {
    value: 'Tschechien',
    items: [
      f('CATU', 'Z. s.', 'Spolek (Verein)'),
      f('3G3D', 'Nadace', 'Stiftung'),
      f('QS6A', 'Nadační fond', 'Stiftungsfonds'),
      f('QJ0F', 'Z. ú.', 'Ústav (gemeinnützige Einrichtung)'),
      f('BL4B', 'O. p. s.', 'Obecně prospěšná společnost (gemeinnützige Gesellschaft)'),
      f('9HLU', 'S.r.o.', 'Společnost s ručením omezeným (GmbH)'),
      f('6CQN', 'A.s.', 'Akciová společnost (Aktiengesellschaft)'),
      f('9RVC', 'Družstvo', 'Genossenschaft'),
      f('XRK7', 'Politická strana', 'Politische Partei oder Bewegung'),
    ],
  },
  {
    value: 'Slowakei',
    items: [
      f('RF3D', 'O. z.', 'Občianske združenie (Verein)'),
      f('U7QK', 'Nadácia', 'Stiftung'),
      f('VRJP', 'N. o.', 'Nezisková organizácia (gemeinnützige Organisation)'),
      f('VSZS', 'S.r.o.', 'Spoločnosť s ručením obmedzeným (GmbH)'),
      f('2EEG', 'A.s.', 'Akciová spoločnosť (Aktiengesellschaft)'),
      f('I7AS', 'Družstvo', 'Genossenschaft'),
    ],
  },
  {
    value: 'Ungarn',
    items: [
      f('876R', 'Egyesület', 'Verein'),
      f('BMYJ', 'Alapítvány', 'Stiftung'),
      f('P9F2', 'Kft.', 'Korlátolt felelősségű társaság (GmbH)'),
      f('BKUX', 'Zrt.', 'Zártkörűen működő részvénytársaság (nicht börsennotierte Aktiengesellschaft)'),
      f('8UEG', 'Nyrt.', 'Nyilvánosan működő részvénytársaság (börsennotierte Aktiengesellschaft)'),
      f('S3DA', 'Bt.', 'Betéti társaság (Kommanditgesellschaft)'),
      f('DPY1', 'Szövetkezet', 'Genossenschaft'),
    ],
  },
  {
    value: 'Slowenien',
    items: [
      f('HJCS', 'Društvo', 'Verein oder Verband von Vereinen'),
      f('6MPY', 'Ustanova', 'Stiftung'),
      f('KBKD', 'd.o.o.', 'Družba z omejeno odgovornostjo (GmbH)'),
      f('1OR3', 'd.d.', 'Delniška družba (Aktiengesellschaft)'),
      f('2CTG', 'Zadruga', 'Genossenschaft'),
      f('QW8S', 's.p.', 'Samostojni podjetnik (Einzelunternehmen)'),
    ],
  },
  {
    value: 'Kroatien',
    items: [
      f('274G', 'Udruga', 'Verein'),
      f('ZMY8', 'Zaklada', 'Stiftung'),
      f('OQWO', 'd.o.o.', 'Društvo s ograničenom odgovornošću (GmbH)'),
      f('LUMA', 'd.d.', 'Dioničko društvo (Aktiengesellschaft)'),
      f('G5RH', 'Zadruga', 'Genossenschaft'),
    ],
  },
  {
    value: 'Rumänien',
    items: [
      f('5NCK', 'ONG', 'Organizație non-guvernamentală (Verein, Stiftung oder andere NGO)'),
      f('XHN1', 'SRL', 'Societate cu răspundere limitată (GmbH)'),
      f('ANDT', 'SA', 'Societate pe acțiuni (Aktiengesellschaft)'),
      f('7B9H', 'Societate cooperativă', 'Genossenschaft'),
      f('FJQ8', 'PFA', 'Persoană fizică autorizată (Einzelunternehmen)'),
    ],
  },
  {
    value: 'Bulgarien',
    items: [
      f('3SHX', 'Sdruzhenie (gemeinnützig)', 'Сдружение в обществена полза (Verein im öffentlichen Interesse)'),
      f('LECS', 'Sdruzhenie', 'Сдружение в частна полза (Verein im privaten Interesse)'),
      f('UFG8', 'Fondatsia', 'Фондация (Stiftung)'),
      f('VJ3G', 'OOD', 'Дружество с ограничена отговорност (GmbH)'),
      f('WVIN', 'EOOD', 'Еднолично дружество с ограничена отговорност (Ein-Personen-GmbH)'),
      f('WTK4', 'AD', 'Акционерно дружество (Aktiengesellschaft)'),
    ],
  },
  {
    value: 'Griechenland',
    items: [
      f('QSYQ', 'Somatio, Idryma', 'Σωματεία, Ιδρύματα (Verein oder Stiftung)'),
      f('HKVP', 'Astiki Eteria', 'Αστική Εταιρία (zivilrechtliche Gesellschaft, oft gemeinnützig)'),
      f('H6OR', 'EPE', 'Εταιρία Περιορισμένης Ευθύνης (GmbH)'),
      f('QCA0', 'IKE', 'Ιδιωτική Κεφαλαιουχική Εταιρία (private Kapitalgesellschaft)'),
      f('W2NK', 'AE', 'Ανώνυμη Εταιρία (Aktiengesellschaft)'),
      f('J3VJ', 'Synetairismos', 'Συνεταιρισμός (Genossenschaft)'),
    ],
  },
  {
    value: 'Zypern',
    items: [
      f('GLCH', 'Somateio, Idryma', 'Σωματεία και Ιδρύματα (Verein oder Stiftung)'),
      f('K9L6', 'Ltd', 'Private limited company (GmbH)'),
      f('BCF5', 'PLC', 'Public limited company (Aktiengesellschaft)'),
      f('W86L', 'Ltd by guarantee', 'Company limited by guarantee (ohne Anteile, oft gemeinnützig)'),
    ],
  },
  {
    value: 'Malta',
    items: [
      f('J4S1', 'Association', 'Verein'),
      f('3U3Y', 'Foundation', 'Stiftung'),
      f('V89C', 'Ltd', 'Private limited liability company (GmbH)'),
      f('C061', 'PLC', 'Public limited liability company (Aktiengesellschaft)'),
      f('F5X7', 'Cooperative', 'Genossenschaft'),
    ],
  },
  {
    value: 'Estland',
    items: [
      f('PRTB', 'MTÜ', 'Mittetulundusühing (Verein ohne Gewinnzweck)'),
      f('1NKP', 'SA', 'Sihtasutus (Stiftung)'),
      f('JC0Y', 'OÜ', 'Osaühing (GmbH)'),
      f('9LJA', 'AS', 'Aktsiaselts (Aktiengesellschaft)'),
      f('GA3A', 'Erakond', 'Politische Partei'),
    ],
  },
  {
    value: 'Lettland',
    items: [
      f('ES2D', 'SIA', 'Sabiedrība ar ierobežotu atbildību (GmbH)'),
      f('VJBO', 'AS', 'Akciju sabiedrība (Aktiengesellschaft)'),
      f('BS22', 'IK', 'Individuālais komersants (Einzelunternehmen)'),
    ],
  },
  {
    value: 'Litauen',
    items: [
      f('F2ZF', 'Asociacija', 'Verein oder Verband'),
      f('HGMH', 'Labdaros ir paramos fondas', 'Wohltätigkeits- und Förderstiftung'),
      f('KWBA', 'VšĮ', 'Viešoji įstaiga (gemeinnützige Einrichtung)'),
      f('BPLS', 'UAB', 'Uždaroji akcinė bendrovė (GmbH)'),
      f('81KA', 'AB', 'Akcinė bendrovė (Aktiengesellschaft)'),
      f('SFYA', 'MB', 'Mažoji bendrija (kleine Gesellschaft)'),
      f('X8J8', 'Politinė partija', 'Politische Partei'),
    ],
  },
  {
    value: 'Türkei',
    items: [
      f('LYA0', 'Dernek', 'Verein'),
      f('RLSQ', 'Vakıf', 'Stiftung'),
      f('R5UT', 'Ltd. Şti.', 'Limited şirket (GmbH)'),
      f('W2SQ', 'A.Ş.', 'Anonim şirket (Aktiengesellschaft)'),
      f('8BXP', 'Kooperatif', 'Genossenschaft'),
    ],
  },
  {
    value: 'USA',
    items: [
      // US forms belong to a state; the most common ones of a few
      f('XTIQ', 'Corporation (Delaware)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('HZEH', 'LLC (Delaware)', 'Limited liability company (GmbH)'),
      f('12N6', 'Nonprofit association (Delaware)', 'Unincorporated nonprofit association (Verein ohne Rechtspersönlichkeit)'),
      f('H1UM', 'Corporation (Kalifornien)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('EI4J', 'LLC (Kalifornien)', 'Limited liability company (GmbH)'),
      f('K7YU', 'Nonprofit corporation (Kalifornien)', 'Public benefit corporation (gemeinnützige Körperschaft)'),
      f('PJ10', 'Corporation (New York)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('SDX0', 'LLC (New York)', 'Limited liability company (GmbH)'),
      f('51RC', 'Nonprofit corporation (New York)', 'Körperschaft ohne Gewinnzweck'),
      f('CNQ3', 'Corporation (Washington, D.C.)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('VNIU', 'LLC (Washington, D.C.)', 'Limited liability company (GmbH)'),
      f('ZJPG', 'Nonprofit corporation (Washington, D.C.)', 'Körperschaft ohne Gewinnzweck'),
      f('TRI2', 'Corporation (Florida)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('8N21', 'LLC (Florida)', 'Limited liability company (GmbH)'),
      f('3N55', 'Nonprofit corporation (Florida)', 'Körperschaft ohne Gewinnzweck'),
      f('ZJTK', 'Corporation (Massachusetts)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('BYFU', 'LLC (Massachusetts)', 'Limited liability company (GmbH)'),
      f('R7QO', 'Nonprofit corporation (Massachusetts)', 'Körperschaft ohne Gewinnzweck'),
      f('C5K7', 'Corporation (Texas)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('WYG5', 'LLC (Texas)', 'Limited liability company (GmbH)'),
      f('OGSS', 'Nonprofit corporation (Texas)', 'Körperschaft ohne Gewinnzweck'),
      f('NHYA', 'Corporation (Bundesstaat Washington)', 'Inc., Corp. (Aktiengesellschaft)'),
      f('F8DD', 'LLC (Bundesstaat Washington)', 'Limited liability company (GmbH)'),
      f('RR8G', 'Nonprofit corporation (Bundesstaat Washington)', 'Körperschaft ohne Gewinnzweck'),
    ],
  },
]

/** "Aktiebolag (Aktiengesellschaft)": what stands in brackets says it in the language of the app. */
const explained = (s: string) => {
  const word = known(s, 'legal'), [, name, what] = /^(.+) \((.+)\)$/.exec(s) ?? []
  return word === s && what ? `${name} (${known(what, 'legal')})` : word
}
export const LEGAL_FORMS: LegalFormGroup[] =
  locale === FIRST_LOCALE
    ? FORMS
    : FORMS.map((g) => ({
        value: countryName(countryCodeOf(g.value)) || g.value,
        items: g.items.map((x) => ({ ...x, short: x.code === NO_LEGAL_FORM || x.short.endsWith(')') ? explained(x.short) : x.short, name: explained(x.name) })),
      }))

const BY_CODE = new Map(LEGAL_FORMS.flatMap((g) => g.items.map((x) => [x.code, x] as const)))
export const legalFormByCode = (code: string) => BY_CODE.get(code)

/** "GmbH", "gGmbH" (GmbH + non-profit), or a form typed in by hand. */
export function legalFormLabel(value: string, nonprofit = false) {
  const form = BY_CODE.get(value)
  if (!form) return value
  return (nonprofit && form.nonprofitShort) || form.short
}

/** What an organisation is: "gGmbH", "Abteilung", "e. V. · aufgelöst 2021"; without anything known "Organisation". */
export function orgKindInfo(t: YThing | undefined) {
  const form = val(t, 'legalForm').trim()
  const what = isDepartment(t) ? tr('legalForm.department') : !form ? tr('legalForm.org') : form === NO_LEGAL_FORM ? tr('legalForm.no-form') : legalFormLabel(form, val(t, 'nonprofit') === '1')
  const dissolved = dateWithLabel(t, ORG_DATE_LABELS.dissolved)?.[1]
  const end = dissolved ? propValue(dissolved) : ''
  return endedBy(end) ? tr('legalForm.dissolved', { what, x: parsePartialDate(end)?.y }).trim() : what
}

/** Stored values that are codes, as text (field history, backups). */
export function shownValue(key: unknown, value: string) {
  if (key === 'legalForm') return legalFormLabel(value)
  if (key === 'orgKind') return value === 'department' ? tr('legalForm.department') : value
  if (key === 'nonprofit') return value === '1' ? known('ja') : value === '0' ? known('nein') : value
  return value
}
