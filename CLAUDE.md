# Tests: so wenig wie nötig

Vor jedem Test fragen: Kann diese Änderung das kaputt machen, was er prüft? Wenn nein, nicht laufen lassen.

| Was sich ändert | Was läuft |
| --- | --- |
| Nur Aussehen (Farben, Ränder, Abstände, Icons, Texte) | `npm run typecheck`. Keine Klicktests. Ein Bildschirmfoto zum Ansehen genügt |
| Logik ohne Oberfläche (`src/model`) | `npm run typecheck` und der passende Test: `npx vitest run <thema>` |
| Was beim Klicken, Wischen oder Tippen passiert | dazu nur der Klicktest für genau diese Sache: `npx playwright test <datei> -g "<name>" --project=computer` (oder `phone`, wenn es ums Handy geht) |
| Server (`worker`, `src/server`), Anmeldung, Passwort, API-Schlüssel, MCP, Freigaben, Sicherungen, Abgleich, CardDAV/CalDAV | `npm run test:server`. Das hat Vorrang und wird nie ausgelassen |
| Nur `changelog.yaml` und `src/version.ts` | `npx vitest run version` |
| Nur Hilfe (`docs` ohne `docs/dev`) | `npx vitest run help` |
| Nur `README.md` und `docs/dev` | `npx vitest run help` (prüft Links und genannte Dateien) |

- Alle Klicktests (`npm run test:app`) nur bei großen Umbauten, die viele Ansichten betreffen, oder wenn es ausdrücklich gewünscht ist.
- Neue Klicktests nur für Abläufe, die leicht unbemerkt kaputtgehen. Nicht für Aussehen.
- Namen, Organisationen, Orte, Fakten und Termine für Tests, Beispiele, Kommentare und Bildschirmfotos kommen aus `tests/invented.json` (`addInvented(doc)` in `tests/model/book.ts`). Fehlt etwas, dort ergänzen, möglichst generisch. Nie etwas nehmen, das zu jemandem aus dem Adressbuch gehören könnte: Der Code ist öffentlich.
- Lief etwas schon und hat sich seitdem nichts daran geändert, läuft es nicht noch einmal.
- GitHub prüft bei jedem Pull Request nur Typen, Lint und Logik (etwa 30 Sekunden) und bei Änderungen am Server dazu den Zugang (`security.yml`). Alle Klicktests laufen dort nur von Hand (Actions, „Checks“, „Run workflow“).
- Bei reinem Aussehen nach dem Ok zum Veröffentlichen nicht auf GitHub warten. Bei Änderungen am Server immer warten, bis „Security“ grün ist.

# Texte

Jeder Text der App steht in `src/i18n/texts.json`, nie im Code: `tr('ort.aufgabe')`. Wie Texte klingen und wie Schlüssel heißen: `src/i18n/STYLE.md` (auch auf https://contacts.thomasrosen.me/components/#texte).

- Wer einen Text anlegt, ändert oder löscht, tut das immer sofort in allen Sprachen. Keine Sprache bleibt zurück.
- Datum, Uhrzeit und Zahlen nur mit `src/i18n/when.ts` und `number`, nie mit festem `'de-DE'`.
- Eigene Bezeichnungen aus dem Adressbuch zeigt `wordText`, geändert werden sie mit `LabelField`.
- `npx vitest run texts` prüft das (auch nach reinen Textänderungen, dauert Sekunden).

# Hilfe und Dokumentation

Alles Geschriebene liegt in `docs`, jede Sache nur an einer Stelle. Übersicht und wie man schreibt: `docs/README.md`.

- **Hilfe** (`docs/basics`, `search`, `files`, `formats`, `connect`): was die App kann, was nicht und wie Formate aussehen. Je Thema ein kurzes Dokument, in allen Sprachen. Menschen lesen es in der App, KIs über `get_help`.
- **Technik** (`docs/dev`, nur Deutsch, nicht in der App): wo etwas im Code steht und was man ihm nicht ansieht. Was die App für Menschen tut, steht dort nicht noch einmal, sondern als Link zur Hilfe.
- `README.md` bleibt kurz und verlinkt nur.

- Etwas Neues oder anderes in der App: im selben Pull Request das passende Dokument ändern oder ein neues anlegen. Nur beschreiben, was es dann wirklich gibt.
- Was eine KI über ein Format wissen muss, steht dort und nicht noch einmal lang in `INSTRUCTIONS` (`src/server/mcp.ts`).
- Ändert sich, wie etwas gebaut ist, ändert sich im selben Pull Request das Dokument in `docs/dev`. Ein neues kommt in die Liste in `docs/README.md`.
- `npx vitest run help` prüft Sprachen, Links, Form und ob es die genannten Dateien gibt.

# Versionen

App und Server haben eine gemeinsame Nummer (`src/version.ts`, Semantic Versioning). Jeder Pull Request, der an App, Server oder Hilfe (`docs` ohne `docs/dev`) etwas ändert, bekommt eine neue: dort und als neuer Eintrag ganz oben in `changelog.yaml` (wie, steht oben in der Datei).

| Was sich ändert | Beispiel |
| --- | --- |
| Fehler behoben, Aussehen, nichts Neues | 1.2.3 → 1.2.4 |
| Etwas Neues, Altes geht weiter | 1.2.3 → 1.3.0 |
| Breaking Change: Server und Apps mit älterer Version verstehen das Neue nicht mehr oder machen damit Daten kaputt (Anfragen, Antworten, Abgleich, gespeicherte Form) | 1.2.3 → 2.0.0 |

- Bei Änderungen an `src/server`, `worker`, `src/browser`, `src/archive` und an dem, was gespeichert wird, immer fragen: Kommt eine ältere Version damit zurecht? Wenn nein, ist es ein Breaking Change und `breaking` sagt, was nicht mehr geht. Server und Apps mit anderer erster Zahl tauschen dann nichts mehr aus, bis beide aktualisiert sind. Wenn es ohne geht, lieber ohne.
- Changelog: höchstens 2 Sätze zusammengefasst, darunter kurze Punkte für Leute, die die App benutzen, in allen Sprachen. Sicherheit immer als `security`. Nichts Privates: Er ist öffentlich.
- Datum, Uhrzeit und Commit nicht eintragen, sie kommen beim Bauen aus Git.
- Hat `main` inzwischen dieselbe Nummer, die eigene weiter erhöhen und darüber eintragen.
- `npx vitest run version` prüft die Datei, GitHub bei jedem Pull Request, ob die Nummer höher ist.

# Desktop-App

Sie wird fast nie neu gebaut: Menüs, Fenster und Server (`src/desktop`, `src/archive`) lädt sie selbst von der Website nach. Neu gebaut wird nur, wenn sich etwas aus `scripts/appKey.ts` ändert (Electron, `desktop/shell.cjs`, `desktop/build.mjs`, `desktop/mac`, Icon). Dann dauert das Veröffentlichen länger, und alle müssen sie neu herunterladen. Deshalb diese Dateien nur anfassen, wenn es nicht anders geht, und Neues lieber in `src/desktop` bauen. Kann das Neue mit älteren Apps nicht laufen, `SHELL` in `desktop/shell.cjs` und `scripts/desktop.ts` erhöhen.

# Components

https://contacts.thomasrosen.me/components/ zeigt alles, woraus die App besteht (öffentlich, ohne Passwort, nur erfundene Daten). Die Seite entsteht beim Bauen aus dem Code (`scripts/scan.ts`): Neue und geänderte Components, Varianten, Icons, Schriftgrößen und Animationen erscheinen von selbst.

Bei jeder Änderung an Components:

- Erst dort nachsehen, ob es schon etwas Passendes gibt. So wenige Components wie möglich: `ListRow`, `Group`, `Notice`, `Empty`, `IconButton`, `PageTop` und `ui/menu` nehmen statt neu bauen. Was gleich aussieht und dasselbe tut, wird eine Component. Was sich deutlich unterscheidet, bleibt getrennt.
- Danach den eigenen Eintrag auf der Seite ansehen (`npx vite`, dann `/components/#<Datei ohne .tsx>`). Stimmt das Beispiel nicht oder kann es nicht geraten werden, steht es in `src/showcase/given.tsx` (Props) oder `src/showcase/examples.tsx` (mehrere zusammen). Neue Ansichten kommen in `SCREENS` (`catalog.ts`), `screens.ts` und `screen.tsx`.
- Icons nur aus `@/components/icons` (Material Symbols). Fehlt eines, dort eintragen.
- Nur benannte Schriftgrößen (`text-3xs` bis `text-4xl`), keine Pixelwerte.
- `npx vitest run components` prüft das und sagt, was fehlt.
- In die Beispiele kommt nie etwas aus dem echten Adressbuch.

# API und MCP

Alles, was man in der App von Hand tun kann, gibt es auch als Aktion in `src/api/actions` und damit von selbst als MCP-Werkzeug (`docs/dev/api.md`).

- Neue oder geänderte Fähigkeit: im selben Zug die Aktion anlegen oder anpassen. Die Logik steht in `src/model`, Ansicht und Aktion rufen dieselbe Funktion auf.
- Jede Aktion nennt ihre Rechte (`needs`, `thing`, `media`). Was etwas wegnimmt oder unwiederbringlich ersetzt, ist `danger` und hat `preview`. Nur `preview` hat, was nichts wegnimmt, aber auch erst bestätigt werden muss: neue Kategorien (`create_list_entry`).
- API-Schlüssel kommen nie in die API oder den MCP-Server. Sie ändert nur `apiKeysEdit.ts` im Browser.
- `src/api` läuft auch auf dem Server: keine Importe mit `@/`, nichts aus dem Browser (außer `local.ts`).
- `npx vitest run api` prüft das, `npm run test:server` den Zugang.
