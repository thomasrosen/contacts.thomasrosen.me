# Texte

Alle Texte der App stehen in `src/i18n/texts.json`, sonst nirgends.

## Ton

- Duzen, aber möglichst ohne Anrede. Nie siezen.
- Kurz wie bei Apple: Wörter statt Sätze, Sätze statt Absätze.
- Nur sagen, was man nicht schon sieht. Keine Einleitung, kein Lob, keine Erklärung, wie die App gebaut ist.
- Alltagswörter statt Technik.
- Eine Sache heißt überall gleich.
- Keine Gedankenstriche, keine Ausrufezeichen, keine Emojis.
- Niemandem ein Geschlecht zuschreiben: neutrale Wörter, sonst mit „:in“.

| Nicht | Sondern |
| --- | --- |
| Weitere Telefonnummer hinzufügen | Telefon hinzufügen |
| Hier kannst du deine Kategorien verwalten | Kategorien |
| Bist du sicher, dass du dieses Foto löschen möchtest? | Foto löschen? |
| Es ist leider ein Fehler aufgetreten! | Keine Verbindung zum Server |

## Bausteine

- Knopf: was passiert. „Speichern“, „Foto löschen“, nie „OK“ oder „Ja“.
- Hinzufügen: immer „X hinzufügen“, auch wenn es schon welche gibt.
- Rückfrage: Titel als kurze Frage. Darunter nur, was man wissen muss, etwa ob es sich zurückholen lässt.
- Fehler: was nicht ging. Wenn man etwas tun kann, was.
- Leere Ansicht: „Keine Fotos“.
- Einstellungen: nur das Hauptwort. „verwalten“ und „bearbeiten“ nicht wiederholen.
- Läuft gerade: mit „…“ am Ende. „Lädt …“
- Kein Punkt nach einzelnen Wörtern, Titeln und Knöpfen. Ganze Sätze haben einen.

## Deutsch (de-DE)

- Anführungszeichen „so“, Uhrzeit 18:30, Datum 24.12.2026.
- Im Knopf steht das Verb hinten: „Adresse kopieren“.

## Englisch (en-GB)

- Britisch: colour, organisation, favourite.
- Knöpfe, Menüs und Titel groß: „Add Address“. Sätze, Fragen und Hinweise normal: „Delete photo?“
- Anführungszeichen “so”, Datum 24/12/2026.
- Nicht Wort für Wort übersetzen. So sagen, wie Apple es auf Englisch nennt: „Abmelden“ ist „Sign Out“.

## Tschechisch (cs-CZ), Spanisch (es-ES), Französisch (fr-FR), Italienisch (it-IT)

- Duzen, wie auf Deutsch. Knöpfe, Menüs und Titel klein wie im Satz, nur das erste Wort groß.
- Knöpfe stehen im Infinitiv („Přidat“, „Añadir“, „Ajouter“), auf Italienisch in der Du-Form („Aggiungi“).
- So sagen, wie Apple es in dieser Sprache nennt.
- Keine Form, die ein Geschlecht festlegt. Wo es nicht anders geht, auf Tschechisch „Vytvořil/a“.
- Anführungszeichen: cs „takto“, es “así”, fr « ainsi », it “così”. Auf Französisch steht vor : ; ? » und nach « ein geschütztes Leerzeichen.
- Mehrzahl: Tschechisch braucht `one`, `few` und `other`, die anderen `one` und `other`.
- Datum: cs 24. 12. 2026, die anderen 24/12/2026.

## App-Icon und Name

- Die App heißt „Contacts“, in jeder Sprache.
- Das Icon steht für sich: kein Text darin, kein Name daneben, wo beides schon zu sehen ist.

## Schlüssel

- `ort.aufgabe`: wo der Text steht und was er tut. Nie, was er sagt.
- Englisch, klein, mit Bindestrichen: `settings.sign-out`. Ändert sich der Wortlaut, bleibt der Schlüssel.
- Was an mehreren Orten dasselbe tut, steht unter `common`.
- Gleiche Aufgaben enden gleich: `-add`, `-delete`, `-confirm`, `-title`.
- Lücken in geschweiften Klammern: `{name}`. In jeder Sprache dieselben.
- Einzahl und Mehrzahl: `{ "one": "{n} Foto", "other": "{n} Fotos" }`.
- Sätze nie aus Stücken zusammensetzen. Die Reihenfolge ist in jeder Sprache anders.

## Neuer oder geänderter Text

- Immer in allen Sprachen zugleich.
- `npx vitest run texts` prüft: keine Sprache fehlt, keine Lücke fehlt, nichts ist übrig, nichts steht im Code.

## Neue Sprache

- Das Kürzel in `locales` eintragen, etwa `de-CH`, `gsw` oder `ksh`, dann die Texte dazu. Was fehlt, kommt aus der nächstliegenden Sprache, sonst aus dem Englischen.
- Sie erscheint von selbst in den Einstellungen und in der Tabelle der Texte.
- Dazu gehören die Hilfe (`src/help`), der Changelog, die Wörter der Suche (`searchWords.*`), die Überschriften und Zeiten der Rezepte (`src/model/guide.ts`) und ein paar Zeilen in `tests/model/languages.test.ts`.

## Bezeichnungen im Adressbuch

- Eigene Namen von Kategorien, Rollen und Feldern stehen nicht in der Datei, sondern im Adressbuch, je Sprache einer (`src/model/words.ts`).
- Mitgelieferte sind dort auf Deutsch gespeichert. Ihre Übersetzung steht in der Datei unter `data`. Nur dort darf eine Sprache fehlen: Dann steht der englische Name da.
- Welcher Name gezeigt wird, hängt nur an der Sprache der App, nie an der Person oder am Browser.
