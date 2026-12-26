# Tests: so wenig wie nötig

Vor jedem Test fragen: Kann diese Änderung das kaputt machen, was er prüft? Wenn nein, nicht laufen lassen.

| Was sich ändert | Was läuft |
| --- | --- |
| Nur Aussehen (Farben, Ränder, Abstände, Icons, Texte) | `npm run typecheck`. Keine Klicktests. Ein Bildschirmfoto zum Ansehen genügt |
| Logik ohne Oberfläche (`src/model`) | `npm run typecheck` und der passende Test: `npx vitest run <thema>` |
| Was beim Klicken, Wischen oder Tippen passiert | dazu nur der Klicktest für genau diese Sache: `npx playwright test <datei> -g "<name>" --project=computer` (oder `phone`, wenn es ums Handy geht) |
| Server, Anmeldung, Passwort, Freigaben, Sicherungen, Abgleich, CardDAV/CalDAV | `npm run test:server`. Das hat Vorrang und wird nie ausgelassen |
| Nur Texte wie README | nichts |

- Alle Klicktests (`npm run test:app`) nur bei großen Umbauten, die viele Ansichten betreffen, oder wenn es ausdrücklich gewünscht ist.
- Neue Klicktests nur für Abläufe, die leicht unbemerkt kaputtgehen. Nicht für Aussehen.
- Lief etwas schon und hat sich seitdem nichts daran geändert, läuft es nicht noch einmal.
- GitHub prüft bei jedem Pull Request nur Typen, Lint und Logik (etwa 30 Sekunden) und bei Änderungen am Server dazu den Zugang (`security.yml`). Alle Klicktests laufen dort nur von Hand (Actions, „Checks“, „Run workflow“).
- Bei reinem Aussehen nach dem Ok zum Veröffentlichen nicht auf GitHub warten. Bei Änderungen am Server immer warten, bis „Security“ grün ist.
