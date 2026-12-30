# Server

Wo das Adressbuch liegt, wie Geräte hineinkommen und welche Versionen zusammenpassen. Für Benutzer: [Offline, Server und Sicherungen](../connect/servers.de-DE.md), [Konten und Passwörter](../connect/accounts.de-DE.md).

Jeder Ort, der das Adressbuch hat, gilt als Server, auch der Browser: Er arbeitet für sich und gleicht ab, wenn er kann. Was überall gleich ist, steht in `src/server/` und kennt weder Cloudflare noch Browser: Abgleich der Kontakte, Anmeldung, API-Schlüssel und MCP, Kontakte und Kalender fürs iPhone, Sicherungen, Bibliothek. Was der Ort dazu mitbringt, steht in seinem Startskript.

Ein Startskript für einen anderen Ort macht zwei Dinge:

- `new AddressBook({ … })` aus `book.ts` mit Datenbank, Dateispeicher, verbundenen Geräten, Wecker und dem ersten Konto (`BookHost`), danach `start()`. Verbindungen gehen an `connected`, `message` und `disconnected`
- Anfragen an `serve` aus `http.ts`

Bei Cloudflare sind das `worker/index.ts`, `worker/files.ts` (R2) und `worker/cut.ts` (Profilbilder ausschneiden für die API). `tests/model/own-book.test.ts` startet denselben Server mit Node, SQLite und Dateien im Speicher, ganz ohne Cloudflare.

- Arten (`kinds.ts`): Ein **Archiv** löscht nie ein Original. Die **Cloud** darf es erst löschen, wenn ein Archiv es hat. Der **Browser** löscht seins, sobald irgendein anderer Server es hat. Wie viele Kopien es woanders geben muss, steht dort in `SERVERS` (`copies`, normal 1)
- Was bleibt (`keep.ts`): Jeder Server zählt selbst, was bei ihm geöffnet wird, bei jeder Art von Datei gleich. Am Limit geht zuerst, was am wenigsten geöffnet wurde; nach drei Monaten zählt ein Öffnen nur noch halb. Was es nirgends sonst gibt, geht nie
- Welches Archiv ein Original hat, steht am Eintrag (`homes`), ob es in der Cloud fehlt, auch (`away`). Beides melden die Archive selbst (`homes.ts`)
- **Die Cloud löscht noch nichts.** Der Weg dafür ist da und ausgeschaltet (`frees` in `kinds.ts`): Ein Archiv liest sein Original dafür noch einmal ganz von der Platte und nennt die Prüfsumme; nur wenn sie, die Größe und alles andere stimmen, geht das Original in der Cloud. Dateien über 256 MB erkennt die App an Größe, Anfang und Ende (`hash`), die Prüfsumme der ganzen Datei steht daneben (`props.sum`, `wholeSum`) und wird im Hintergrund gerechnet; fehlt sie, bleibt das Original

## Der Server im Browser

Die App fragt nur den Server in diesem Browser, für alles: Kontakte, Bilder, Dateien, Texte, Umrisse der Karte. Fehlt ihm etwas, holt er es bei den anderen (`src/server/peers.ts`, normal die Cloud; beim Anmelden lässt sich ein anderer wählen) und behält es. Was in der App geändert wird, steht zuerst bei ihm und geht von dort an die anderen, sobald sie erreichbar sind. Einmal muss er alles geladen haben, danach geht die App auch offline auf, mit dem Stand von zuletzt.

- `server.worker.ts` startet dasselbe `AddressBook` wie bei Cloudflare in einem Worker, mit SQLite als WebAssembly (`sqlite.ts`) und einem Ordner, den nur diese Seite lesen kann (`files.ts`, OPFS). Nur dort liegt, was noch nicht woanders ist
- Mehrere Tabs: Nur der Worker eines Tabs hat die Datenbank (Web Lock), alle anderen sprechen über einen BroadcastChannel mit ihm. Geht der Tab zu, übernimmt der nächste. Ein gemeinsamer Worker für alle Tabs (SharedWorker) geht nicht: Nur ein eigener Worker darf die Dateien so öffnen, wie SQLite es braucht
- Die Seite redet mit ihm über `page.ts` (Anfragen wie an einen Server, `/device/…` gibt es nur auf dem Gerät) und `provider.ts` (Dokument und wer gerade da ist). Was beim Schließen noch nicht bestätigt war, merkt sich `page.ts` und sagt es beim nächsten Öffnen
- Erlaubt der Browser keine Dateien (manche privaten Fenster), läuft alles im Arbeitsspeicher; „Synchron“ sagt es dann
- Umstellungen alter Daten macht nur der Server mit `leads`, also die Cloud, sonst entstünde alles doppelt
- Beim ersten Start mit diesem Server löscht `freshStart.ts` die alten Datenbanken in IndexedDB und lädt alles neu aus der Cloud
- Geprüft in `tests/app/own-browser.spec.ts`
- Warum das offizielle SQLite (`@sqlite.org/sqlite-wasm`, 415 KB komprimiert): Es antwortet sofort, wie es der gemeinsame Code braucht, und kommt ohne besondere Kopfzeilen aus. Turso, die Neufassung in Rust, ist im Browser rund 3,9 MB groß und braucht Kopfzeilen, mit denen eingebundene fremde Inhalte schwierig werden

## Versionen

App und Server haben dieselbe Nummer, `VERSION` in `src/version.ts`. Was in welcher neu ist, steht in `changelog.yaml`; wann welche Zahl steigt, in [`CLAUDE.md`](../../CLAUDE.md).

- Es passt zusammen, was dieselbe erste Zahl hat (`compare`). Jede Anfrage an einen Server nennt die eigene Version (`x-contacts-version`, in Adressen `v=`). Passt sie nicht, antwortet er mit 426 und seiner Version, auch beim Anmelden. Wer keine nennt, zählt als 1.0.0.
- Umgekehrt fragt jeder Browser und jedes Archiv vor dem Verbinden `/api/who` nach der Version dort. Passt sie nicht, wird nicht verbunden, und die Liste der Server sagt, welche Seite aktualisiert werden muss. Was noch zu senden ist, bleibt liegen und geht danach raus. Ist der Server neuer, sucht die App gleich nach ihrem Update.
- Nicht betroffen sind CardDAV, CalDAV und MCP: Sie haben eigene, feste Protokolle.
- `scripts/changelog.ts` macht aus der Datei beim Bauen `/changelog.json` (öffentlich) und `virtual:changelog` (in der App). Datum, Uhrzeit und Commit nimmt es aus Git: wann die Zeile mit der Version auf `main` kam. Dafür braucht das Bauen die ganze Geschichte (`fetch-depth: 0`).
- Vor dem Update zeigt die alte App aus `/changelog.json`, was neuer ist als sie selbst (`UpdatePrompt`). Alles steht unter Entwickler-Tools, „Changelog“ (`Changelog.tsx`).

## Anmeldung

Das Passwort wird nur beim Anmelden gesagt und nirgends aufgehoben (`src/server/sessions.ts`, `src/model/session.ts`, im Browser `src/model/door.ts`).

- Jeder Browser und jedes Archiv hat bei jedem Server eine eigene Sitzung: ein Schlüsselpaar, dessen privater Teil im Browser nicht ausgelesen werden kann (WebCrypto, IndexedDB). Damit unterschreibt er die Bitte um ein Token, das 30 Minuten gilt. Mit jedem Token wechseln die Schlüssel. Wird ein ersetzter Schlüssel noch einmal benutzt, hat jemand eine Kopie: Dann endet die Sitzung für beide.
- **Konten** (`src/server/accounts.ts`, in der App „Server“, „Konten“): Hinein kommt man nur mit einem Konto, Programme mit einem API-Schlüssel. Ein gemeinsames Passwort gibt es nicht. Das erste Konto entsteht beim Einrichten (unten, „Eine neue Cloud einrichten“) und gehört dem Super-Admin. Er lädt andere aus dem Adressbuch mit einem Link ein (`/#einladung=…`), der einmal und 7 Tage gilt. Wer ihn öffnet, wählt E-Mail-Adresse und Passwort (mindestens 10 Zeichen) und ist angemeldet. Danach gilt jede E-Mail-Adresse, die auf der eigenen Karte steht. Vergessen: ein neuer Link.
  - Konten hat nur der führende Server, die Cloud. Sie stehen in seiner Datenbank, nicht im Adressbuch: Das hat jedes Gerät und könnte es ändern. Von Passwort und Link kennt er nur Prüfsummen.
  - Ein Archiv, das mit einer Cloud synchronisiert, fragt sie beim Anmelden (`/api/accounts/check`) und merkt sich die Prüfsumme für die Zeit ohne Internet. Alle 5 Minuten (`follow`) holt es, was dort geändert oder entfernt wurde, und meldet die Betroffenen ab. Ohne Cloud hat es eigene Konten.
  - Ein Archiv ist nie offen, auch nicht auf demselben Computer. Das Fenster der Desktop-App kommt mit dem Schlüssel von jedem Start hinein und braucht kein Konto. `network: true` geht erst, wenn es eines gibt.
  - Was ein Konto sieht und ändern darf, bestimmen die [Bereiche](areas.md).
  - Wie API-Schlüssel und Sitzungen gibt es sie nicht in API und MCP. Geprüft in `tests/model/accounts.test.ts` und `tests/app/accounts.spec.ts`.
- 4 Wochen nach der letzten Benutzung ist sie zu Ende, ebenso nach einem neuen Passwort des Kontos (außer dort, wo es geändert wurde), oder über „Server“, „Angemeldete Geräte“. Offene Verbindungen gehen dann zu. Daten im Browser bleiben, auch noch nicht gesendete.
- Nach 10 verschiedenen falschen Passwörtern wartet eine IP-Adresse 10 Minuten, auch bei CardDAV und CalDAV. Bei IPv6 zählt der ganze Anschluss (`/64`) als eine. Nach 100 falschen von überall zusammen gilt das Passwort für den Rest der 10 Minuten nur noch von Adressen, von denen es seit dem letzten Start schon einmal richtig kam (`Guesses` in `src/server/password.ts`). Wer angemeldet ist, merkt davon nichts.
- Ist bei der Cloud noch nichts eingerichtet, lässt sie niemanden hinein. Offen ohne Konto ist sie nur unter `localhost`, einer IP-Adresse oder `.local`, also beim Entwickeln (`src/server/openWithout.ts`).
- Jeder Server hat eine feste ID (`/api/who`). Ist er unter seiner Adresse nicht da, wird er unter den anderen gesucht, die er der Cloud gesagt hat, und an der ID erkannt.
- Als Kopfzeile `x-access-key` oder `?key=` gilt nur das Token einer Sitzung, nie das Passwort: Das wird allein beim Anmelden gesagt (`POST /api/session`) und steht in keiner Adresse. Skripte holen sich ein Token mit `npm run -s token` (`scripts/token.mjs`, fragt nach E-Mail-Adresse und Passwort, gilt 30 Minuten).
- `safeHeaders` (`scripts/boot.ts`) schreibt die Regeln für den Browser: nur Skripte der App, kein Einbetten, nur HTTPS. Was sie verbieten und die App doch braucht, lässt jeden Klicktest scheitern.
- Geprüft in `tests/model/sessions.test.ts` und `tests/app/session.spec.ts`. Sitzungen gibt es wie API-Schlüssel nicht in API und MCP.

### Eine neue Cloud einrichten

`npm run -s account | npx wrangler secret put FIRST_ACCOUNT` fragt nach E-Mail-Adresse und Passwort und legt beides beim Worker ab, vom Passwort nur die Prüfsumme. Damit meldet man sich in der App an, sagt, wie man heißt, und ist Super-Admin. `FIRST_ACCOUNT` gilt genau einmal und kann danach weg. Neu gesetzt gilt es noch einmal: So kommt ein Super-Admin wieder hinein, der sein Passwort vergessen hat und den niemand einladen kann. Das Passwort bekommt dann die Person, auf deren Karte diese E-Mail-Adresse steht, sonst der Super-Admin.

### Clouds von vor 1.44.0

Das alte `ACCESS_KEY` öffnet nur noch eine Cloud ganz ohne Konto, um dort das erste anzulegen; so lange gilt es (oder `CARDDAV_PASSWORD`) auch auf iPhones. Mit dem ersten Konto ist abgemeldet, wer sonst noch damit da war, und nichts gilt mehr außer Konten und API-Schlüsseln. Server, die damit angemeldet waren, gehören dann dem Super-Admin. Beide Secrets können weg: `npx wrangler secret delete ACCESS_KEY`.
