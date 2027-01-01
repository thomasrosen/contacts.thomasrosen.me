# Entwickeln

Die Regeln für jede Änderung (Tests, Texte, Hilfe, Versionen, Components, API) stehen in [`CLAUDE.md`](../../CLAUDE.md). Hier steht, wie man die App startet, prüft und veröffentlicht.

## Lokal

```bash
npm install
npm run dev        # http://localhost:5173, Worker und Durable Object laufen lokal in workerd
```

- Zweites „Gerät“: http://b.localhost:5173 (eigener Speicher)
- Offline und PWA: `npm run build && npm run preview`, Seite laden, Server stoppen, neu laden
- Ohne Konto offen ist ein Server nur unter `localhost`, einer IP-Adresse oder `.local` ([Anmeldung](server.md#anmeldung))
- Workers AI läuft lokal nicht mit: [KI](ai.md)

## Tests

```bash
npm test           # Logik, wenige Sekunden (Vitest)
npm run test:server # Zugang und Server, ohne Browser (Playwright)
npm run test:app   # alle Klicktests im Browser und der Server, einige Minuten (Playwright)
```

Wann welche laufen, steht in `CLAUDE.md`: so wenige wie nötig, Sicherheit zuerst.

- `tests/model/<thema>.test.ts` – Logik aus `src/model` und `worker`, ohne Browser; Helfer in `tests/model/book.ts` (`newBook`, `person`, `org`, `twoDevices` …)
- `tests/app/*.spec.ts` – echter Browser (Computer- und iPhone-Größe) gegen den echten Worker, der dafür lokal mit leerem Adressbuch startet; Helfer in `tests/app/app.ts` und `tests/app/server.ts`. Nichts davon geht ins Internet
- Tests hängen möglichst nicht am Layout: Daten kommen über ein zweites „Gerät“ (`device()`), Ansichten öffnet `openApp()`
- Alle Klicktests eines Laufs teilen sich ein Adressbuch, das dabei voller wird: nach eigenen Namen filtern, keine festen Tage nehmen und nichts zählen, was andere Tests auch anlegen
- Nur erfundene Namen, keine echten KI- oder Kartendienste. Personen, Organisationen, Orte, Verbindungen, Fakten und Termine zum Benutzen stehen in `tests/invented.json`; `addInvented(doc)` aus `tests/model/book.ts` legt sie alle an, auch über ein zweites „Gerät“ (`addInvented((await device()).doc)`)
- GitHub prüft bei Pull Requests Typen, Lint und Logik (`checks.yml`), bei Änderungen am Server dazu den Zugang (`security.yml`). Klicktests laufen dort nur von Hand, auf mehrere Maschinen verteilt

## Texte

Jeder Text der App steht in `src/i18n/texts.json`, in allen Sprachen, nie im Code: `tr('ort.aufgabe')`. Wie Texte klingen und wie Schlüssel heißen: [`src/i18n/STYLE.md`](../../src/i18n/STYLE.md). Datum, Uhrzeit und Zahlen nur mit `src/i18n/when.ts`. `npx vitest run texts` prüft es.

## Versionen

Jeder Pull Request, der App oder Server ändert, erhöht `VERSION` in `src/version.ts` und bekommt einen Eintrag oben in `changelog.yaml`. Was zusammenpasst und wie die App davon erfährt: [Versionen](server.md#versionen).

## Veröffentlichen

Jeder Push auf `main` veröffentlicht per GitHub Action (`.github/workflows/deploy.yml`) nach https://contacts.thomasrosen.me. Von Hand neu starten: Actions > Deploy > „Run workflow“.

- GitHub-Secret `CLOUDFLARE_API_TOKEN` (Vorlage „Edit Cloudflare Workers“). Die Account-ID steht in `wrangler.jsonc`
- Vom eigenen Rechner: `npx wrangler login && npm run deploy`
- Eine neue Cloud: [Eine neue Cloud einrichten](server.md#eine-neue-cloud-einrichten)
- Die Desktop-App wird nur neu gebaut, wenn es nicht anders geht: [Desktop-App](desktop.md)
- Sicherung vom Server holen: `curl -o backup.yjs "https://contacts.thomasrosen.me/parties/address-book/main/backup?v=2&key=$(npm run -s token)"`
