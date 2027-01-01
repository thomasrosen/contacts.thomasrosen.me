# Aufbau

Contacts ist local-first: Jedes Gerät hat das Adressbuch als Yjs-Dokument in einem eigenen SQLite und gleicht ab, wenn es kann. Die Cloud ist ein Cloudflare Durable Object, die App eine PWA, die auch offline aufgeht.

## Ordner

| Ordner | Was darin steht | Mehr |
| --- | --- | --- |
| `src/model/` | Datenmodell und Logik ohne Oberfläche: `schema.ts` (Feldnamen nach vCard 4.0, Merge-Regeln), `ops.ts` und `ops/` (alle Änderungen am Dokument), `sync.ts` (verbindet das Dokument mit dem Server im Browser) | |
| `src/model/areas/` | wer was sieht und ändern darf | [Bereiche](areas.md) |
| `src/components/` | Oberfläche (shadcn/ui auf Base UI): Liste (virtualisiert), Graph (Canvas, Layout mit d3-force im Web Worker `graphLayout.worker.ts`), Karte, Editoren | [Oberfläche](ui.md) |
| `src/state/ui.ts` | wo man in der App ist, nur auf dem Gerät | [Oberfläche](ui.md#app-zustand) |
| `src/server/` | der Server, egal wo er läuft: `book.ts` (das Adressbuch: Yjs-Relay ohne Dokument im Speicher), `http.ts` (welche Adresse was beantwortet und wer darf) | [Server](server.md) |
| `worker/` | Startskript für Cloudflare: `index.ts` (Worker und Durable Object `AddressBook`), `files.ts` (R2), `move.ts` (Umzug in die EU) | [Server](server.md) |
| `src/browser/` | Startskript für den Browser und alles, womit die App mit ihm spricht | [Server](server.md#der-server-im-browser) |
| `src/archive/` | der Server für den eigenen Computer | [Archiv](archive.md) |
| `src/desktop/`, `desktop/` | die App für Mac und Windows | [Desktop-App](desktop.md) |
| `src/api/` | jede Fähigkeit als Aktion, daraus die MCP-Werkzeuge | [API und MCP](api.md) |
| `src/i18n/` | alle Texte der App in `texts.json`, Regeln in `STYLE.md` | [Entwickeln](develop.md#texte) |
| `src/help/`, `docs/` | die Hilfe und diese Dokumentation | [Übersicht](../README.md) |
| `src/showcase/` | die Seite `/components/` | [Oberfläche](ui.md#components) |
| `tests/` | Logik (`tests/model`) und Klicktests (`tests/app`) | [Entwickeln](develop.md#tests) |
| `scripts/` | was beim Bauen läuft: Ladebildschirm, Changelog, Components, Desktop | |

## Daten

- Alles im Adressbuch ist ein Ding mit einer Art (`person`, `org`, `event`, `place`, `fact`, `topic` …) und Einträgen. Felder heißen wie in vCard 4.0 (`adr`, `tel`, `note`)
- Fotos, Dateien und Texte liegen nicht im Yjs-Dokument, sondern in eigenen Tabellen des Servers und im Dateispeicher: [Fotos und Dateien](files.md)
- Ändern zwei dasselbe Feld gleichzeitig, landet der überschriebene Wert in dessen Verlauf (`src/model/conflicts.ts`)
- Wer gerade in welchem Feld ist, zeigt `src/components/FieldPeople.tsx`
- Neue IDs macht immer `uid` (`src/model/ids.ts`), nie `crypto.randomUUID()`: kurz wie `k7Rm2xP`, ohne verwechselbare Zeichen (0 O 1 I l), immer mit mindestens einer Ziffer. Sie beginnen bei 7 Zeichen und werden von selbst länger, wenn unter allen IDs eine Kollision wahrscheinlicher als 1 % wird (8 Zeichen ab etwa 160.000 IDs, 9 ab 1,2 Millionen). Alte UUIDs bleiben, eine Umstellung gibt es nicht

## Datenumstellungen

Alle einmaligen Umstellungen alter Daten stehen in einer Liste in `src/model/migrations.ts`, in der Reihenfolge, in der sie laufen.

- Jeder Schritt hat `needs` (prüft die Daten selbst, keine Versionsnummer) und `run` (darf mehrfach laufen)
- Nur der führende Server führt sie aus, beim Start (`checkData` in `worker/index.ts`), mit einer Sicherung vor jedem Schritt, der etwas zu tun hat. Geladene Sicherungen laufen auf ihrer Kopie auch durch
- Die App liest danach nur die aktuellen Felder, ohne Rückfälle auf alte
- Neuer Schritt: eigene Datei unter `src/model` (nur relative Importe), hinten in die Liste, `SCHEMA_VERSION` in `schema.ts` erhöhen (große Adressbücher werden nur dann geprüft)
- Ein Schritt kann raus, wenn kein Adressbuch und keine wichtige Sicherung ihn mehr braucht (`since` hilft beim Einschätzen)

## Aufrufe und Änderungen

Ganz unten auf jeder Seite steht, wie oft sie geöffnet und geändert wurde, ein Klick zeigt, von wem (`src/components/Usage.tsx`, `src/model/usage.ts`).

- Ein Aufruf zählt nach einer Sekunde. Aufrufe liegen in einer eigenen Tabelle auf dem Server (`src/server/usage.ts`), offline gezählte kommen später dazu, jede Lieferung nur einmal
- Änderungen stehen schon im Dokument (Verlauf jeder Angabe), nur die an Fotos zählt der Server
- Daneben steht, wann das zuletzt war (`at`). Server und Apps vor 2.32 kennen es nicht, dann ist es 0

## Relevanz

Für Benutzer: [Relevanz](../basics/relevance.de-DE.md). Jede Liste, die nach Relevanz sortiert, fragt dieselbe Stelle: `matters` in `src/model/matters.ts` gibt für jede ID eine Zahl (`of`), `byMatter` sortiert eine Liste, `likelyPeople` schlägt Personen vor. Gewichte stehen oben in der Datei.

Die Zahl ist eine Summe aus vier Teilen, jeder mit seinem Höchstwert:

| Teil | Höchstens | Woraus |
| --- | --- | --- |
| `NOW` | 3 | Termine, Tasks, besondere Tage (Geburtstage umso mehr, je näher jemand ist), Fakten mit Datum, neue Fotos, neue Verbindungen |
| `CLOSE` | 2 | `tieOf` in `closest.ts`, nur Personen und Organisationen |
| `LATELY` | 1,5 | zuletzt geöffnet (`at`), angelegt, geändert, in einem Fakt oder Text genannt |
| `HABIT` | 1 | Aufrufe, dazu die Wurzel der Änderungen |

Mehrere Gründe im selben Teil ergänzen sich (`both`), kommen aber nie über den Höchstwert. Bei Gestorbenen zählen `CLOSE` und `HABIT` nur zu 30 %.

- Texte geben in `LATELY` etwas an die weiter, die sie nennen (`NAMES`), und bekommen in `NOW` etwas von ihnen (`NAMED`). Wen ein Text nennt, kommt aus `namedInTexts` in `mentions.ts`: Erwähnungen und Verknüpfungen, auch von Notizen. Es bleibt bei diesem einen Schritt, deshalb rechnet `near` nie mit dem, was aus Texten kam
- Kommen Aufrufe oder Texte erst nach dem Start an, sortieren offene Listen einmal neu (`useUsageLoaded`, `textsCame`)
- Gespeichert wird nichts. Was für alle gleich ist (Termine, Tasks, Tage, Fakten, Fotos), wird einmal ausgerechnet und bleibt höchstens zehn Minuten oder bis sich im Adressbuch etwas ändert
- Für eine ganze Liste einmal `matters` aufrufen und `of` behalten
- Aufrufe, Fotos, Dateien und Texte kommen über `countElsewhere` aus `usage.ts` dazu, weil es sie nur in der App gibt. Der Server sortiert ohne sie
- Viele, die am selben Tag angelegt wurden (ein Import), und Termine mit vielen Gästen zählen je Person weniger
- Im Adressbuch gilt bei Gleichstand, was heute am nächsten liegt. Ein Stapel zählt wie das Relevanteste darin
- `familiar` in `relevance.ts` ist etwas anderes: wie gut man jemanden kennt, um beim Lesen eines Fakts zwei mit demselben Namen zu unterscheiden. Das soll nicht jeden Tag anders sein

## Schnell bleiben

Verbindungen, Namen und Listen über das ganze Adressbuch kommen aus einem Index in `ops.ts` (`docIndex`, `memoDoc`), der aus den Änderungen nachgeführt wird. Liste und Graph zeichnen gebündelt neu (`useDocVersion` mit `throttleMs`), nur die Editoren sofort.
