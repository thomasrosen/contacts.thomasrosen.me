# Archiv und eigene Server

Der Server für den eigenen Computer (`src/archive/`, Node mit seinem eigenen SQLite): hebt Originale auf einer eigenen Festplatte auf und gleicht mit anderen Servern ab. Für Benutzer: [Offline, Server und Sicherungen](../connect/servers.de-DE.md). Die App drumherum: [Desktop-App](desktop.md).

## Der Ordner

Man wählt einen Ordner; liegt darin schon etwas, fragt die App vorher, denn die Unterordner werden durch solche nach Datum ersetzt.

- Was darin liegt, geht nie in die Cloud: Dorthin gehen nur der Eintrag und die Vorschauen (`scan.ts`). Neue Dateien bemerkt es selbst. Verschobene und umbenannte erkennt es an der Prüfsumme, auch wenn es dabei nicht lief. Doppelte bekommen nur einen Eintrag. Ordner, die wie eine Datei aussehen (Fotos-Mediathek), und versteckte bleiben außen vor
- Was in der Cloud liegt und hier noch nicht, holt es sich und prüft es
- Alles liegt in `Jahr/Jahr-Monat`: nach dem Aufnahmedatum, ohne eines nach dem Tag, an dem es dazukam. Auch was man selbst hineinlegt, und nach einer Änderung des Datums (`sort` in `scan.ts`). Dateien behalten ihren Namen, bei gleichen kommt eine Nummer dazu. `.aae` und `.xmp` ziehen mit. Leere Ordner gehen nach einer Minute Ruhe. Liegen bleibt, was das Archiv nicht liest (Verstecktes, Mediatheken, `ignore`), und was in Paketen wie `.key` oder `.logicx` steckt
- Gefragt wird nur beim Auswählen eines Ordners, in dem schon etwas liegt (`asksToSort`; ohne Fenster `set --sort true`). Ein eingerichteter Ordner wird ohne Frage sortiert. Der Benutzerordner selbst geht nicht
- Für die Cloud ist das egal: Dort heißt jedes Original nur wie die ID seines Eintrags (`worker/files.ts`), ohne Ordner. Pfade kennt nur das Archiv, in der Tabelle `disk`
- Es löscht nie ein Original und ändert nie seinen Inhalt. Fehlt eines, steht das am Eintrag, der Eintrag bleibt
- Auf Wunsch löscht die Cloud ihre Originale, sobald sie hier liegen: `cloud: { deleteOriginals: true }` in der YAML-Datei oder `init --delete-in-cloud true`, mit `videos` statt `true` nur die von Videos, von denen eine kleine Version zum Ansehen in der Cloud liegt. Normal ist es aus. Das Archiv liest dafür jede Datei noch einmal ganz und nennt die Prüfsumme, erst dann löscht die Cloud (`src/server/homes.ts`). Einträge und Vorschauen bleiben. Das gilt auch für Dateien über 256 MB: Fehlt von einer noch die Prüfsumme der ganzen Datei, liest das Archiv sie einmal ganz aus der Cloud und vergleicht
- Es sagt der Cloud alle 10 Minuten, wie viel Platz es wofür braucht (`used`); zu sehen für jeden Server unter „Server“
- Im Ordner liegt `.contacts`: Datenbank mit den Kopien der letzten 7 Tage, Vorschauen, Nummer des Archivs. Ist die Platte weg, der Ordner ein anderer oder fehlt die Datenbank, tut es nichts und sagt es (`stateOf` in `config.ts`). Datenbank neu aufbauen: `start --new-database`
- `main.ts`: `start` passt nur auf und startet den Server (`run`) als eigenen Prozess, sobald der Ordner da ist. Einstellungen stehen in einer YAML-Datei (`where` zeigt, wo), mehrere Archive mit `--config`
- Neue Dateien im Ordner kommen in den eigenen Bereich dessen, dem der Ordner gehört (`as`, sonst das Konto, mit dem das Archiv an der Cloud angemeldet ist), oder in die Bereiche aus `areas` (`fresh` in `archive.ts`, in der App „Neue Dateien im Ordner kommen in“). Ist niemand bekannt, in den ersten Bereich
- Es kennt dieselben Konten wie die Cloud (ohne Cloud hat es eigene) und ist normal nur von diesem Computer aus erreichbar (`http://localhost:4748`). In der App: beim Anmelden „Server“, oder unter „Server“ als weiterer Server, den ein Browser nur nach Originalen fragt (`src/model/servers.ts`). Chrome fragt einmal, ob die Seite das darf. HTTPS und HTTP laufen auf demselben Port (`certificate.ts`): HTTP nur von diesem Computer, aus dem Netzwerk nur HTTPS. Das Zertifikat macht das Archiv selbst, es gilt nur für `localhost` und `<name>.local`. Safari braucht es, dafür einmal `trust` oder in der App unter „Dieser Computer“ „Safari den Zugriff erlauben …“. Ein anderes: `https: { cert, key }` in der YAML-Datei

```
npm run build:archive
node dist-archive/contacts-archiv.mjs init
node dist-archive/contacts-archiv.mjs start
```

Mit `database: local` in der YAML-Datei (`--database local`) gibt es keine Cloud: Das Adressbuch liegt nur auf diesem Computer, in einer eigenen Datei (`local.db`). Beim ersten Mal beginnt sie mit einer Kopie dessen, was da ist. Kalender- und Kontakte-Abo, MCP und API-Schlüssel beantwortet dann dieser Server (`web.ts`), sonst nur die Cloud. Für die Abos braucht er ein Konto (`set --mail … --password …`), für ein iPhone außerdem `network: true`. Programme auf demselben Computer nehmen `http://localhost:4748/mcp`; Claude im Browser kommt nicht heran, weil dort die Server von Anthropic fragen.

Mit `kind: relay` ist derselbe Server kein Archiv, sondern arbeitet wie eine Cloud: Er liest den Ordner nicht, nimmt an, was man ihm schickt (nach `.contacts/originals`), und löscht nur diese eigenen Kopien wieder. Mit `database: local`, sobald `copies` Archive sie gerade gelesen haben und deren `deleteOriginals` an ist; mit der Datenbank einer Cloud, sobald diese das Original hat. Was im Ordner schon lag, bleibt immer. Wieder als Archiv kommt alles Eigene in den Ordner.

`files: r2` legt die Originale einer solchen Cloud in einen Bucket bei Cloudflare R2 (`r2.ts`, S3-Schnittstelle, nur unter `contacts/<id>/`, höchstens 4,9 GB je Datei, Größeres bleibt im Ordner). Die Datenbank liegt immer auf dem Computer: D1 und Durable Objects lassen sich von außen nicht so schnell und gleichzeitig fragen, wie der Server es braucht. Wer sie bei Cloudflare will, verbindet sich mit dem Server dort.

Er hört ohne `network: true` nur auf `127.0.0.1` und `::1`, mit auf allen Adressen oder nur auf der in `host`, immer auf `port`. Unter seiner Adresse zeigt er im Browser, wie man hineinkommt.

`speech: parakeet` oder `speech: whisper` (`contacts-archiv set --speech …`, in der App unter „Transkripte“) schreibt auf diesem Computer auf, was in Aufnahmen und Videos gesagt wird (`src/archive/speech.ts`). Das Modell lädt der Server einmal in den Ordner `speech` neben der YAML-Datei und vergleicht die Prüfsummen. Es läuft in einem eigenen Prozess, der nach 5 Minuten ohne Arbeit endet. Mit 40 deutschen Lesungen gemessen: Parakeet (672 MB, 25 europäische Sprachen) macht bei 7 von 100 Wörtern Fehler und ist auf zwei Prozessorkernen 14-mal so schnell wie gesprochen; Whisper (574 MB, rund 100 Sprachen) bei 6 von 100, ist ohne Grafikchip aber zu langsam und deshalb nur auf Macs mit Apple-Chip wählbar. Ein neues Modell ist ein Eintrag in `MODELS`; `.github/workflows/speech.yml` probiert alle auf Mac, Windows und Linux.

`maxStorage: 500 GB` begrenzt, was alles zusammen belegen darf: Ist es voll, holt das Archiv nichts mehr. Gelöscht wird deswegen nichts. Ohne Angabe zählt, was auf der Platte des Ordners frei ist. Für die Cloud heißt es `MAX_STORAGE` (`vars` in `wrangler.jsonc`) und wird nur angezeigt. Im Browser gilt die Grenze für die ganze App (`src/model/storageLimit.ts`): erst weniger Fotos, dann gehen Karte und KI-Modelle.

Ändert sich mit `database: cloud` die Adresse der Cloud, bleibt die alte Kopie als `archiv.<Zeit>.db` liegen und eine neue beginnt.

## Mehrere Server synchronisieren

`servers:` in der YAML-Datei (in der App „Synchronisieren“, sonst `init --server <Adresse> --server-mail <E-Mail-Adresse> --server-password <Passwort>` und `--remove-server <Adresse>`) nennt beliebig viele Server, Clouds und Archive. Danach haben alle dasselbe: Adressbuch, Einträge und Texte der Dateien, Profilbilder, Umrisse der Karte und Zähler. Originale liegen nur auf Archiven (und bei der Cloud, solange sie sie nicht löschen darf).

- **Anmelden muss man sich nur an einer Seite**, mit dem Konto beim anderen Server. Der andere Server fragt danach alle, die bei ihm angemeldet sind, ob der neue auch etwas bringen darf (`src/server/allowed.ts`, `GET/POST /media/allowed`, `ServerRequests.tsx`). Bis jemand zustimmt, wird nur geholt: Der andere Server bekommt nichts, auch keine Änderungen, keine Vorschauen und keine Zähler. Mit dem Ja macht er eine Sicherung, danach geht alles in beide Richtungen, auch was in der Zwischenzeit hier geändert wurde. Ein Nein lässt sich später ändern. Das ist eine Absprache zwischen den Servern, kein Schutz: Wer ein Konto hat, kann sowieso alles ändern. Verbindungen aus 1.5.0 gehen ohne Frage weiter
- **Beim ersten Mal** (`meet` in `peers.ts`, `join.ts`) werden beide Adressbücher eines. Vorher macht jeder eine Kopie: hier `.contacts/copies/vor-dem-abgleich-<Zeit>.sqlite`, dort eine normale Sicherung. Kategorien und Labels, die jedes Adressbuch von Anfang an hat, gibt es danach einmal; eigene Änderungen daran bleiben. Dieselbe Datei auf beiden wird ein Eintrag mit allen Verknüpfungen. Dieselbe Person ist zweimal da und steht dann unter „Duplikate“
- **Danach** gibt jeder weiter, was er von einem anderen erfährt (`forward`, `POST /media/sync`). So reicht es, wenn alle irgendwie zusammenhängen, auch im Kreis oder über mehrere Stationen. Werden zwei Netzwerke an einer Stelle verbunden, haben beide alles
- Haben zwei denselben Eintrag verschieden, gilt die neuere Änderung (`isNewer`), überall dieselbe. Zähler nehmen die höhere Zahl und kommen spätestens nach 10 Minuten an
- Unterbrochen geht es dort weiter, wo es war. Ein Server, der die Verbindung nur bekommt, muss nur einmal zustimmen
- Ein Archiv holt Originale nur von Servern, die es selbst fragen kann. Steht die Verbindung nur auf der anderen Seite, zeigt es, wo das Original liegt
- Einträge aufräumen und umstellen darf nur einer (`leads`): ein Server ohne `servers`, normal die Cloud

Geprüft in `tests/model/join.test.ts` mit eigenen Datenbanken.
