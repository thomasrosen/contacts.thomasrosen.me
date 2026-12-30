# Contacts

Ein gemeinsames Adressbuch für Menschen, die zusammengehören: Personen und Organisationen mit ihren Verbindungen, Terminen, Orten, Fakten, Fotos und Dateien. Es läuft unter https://contacts.thomasrosen.me.

- **Lokal zuerst:** Jedes Gerät hat alles, was es sehen darf, und geht auch ohne Internet. Abgeglichen wird, sobald es geht
- **Gemeinsam:** Jede Person hat ein eigenes Konto. Wer was sieht, bestimmen Bereiche
- **Eigene Server:** Neben der Cloud kann ein eigener Computer das Adressbuch und die Originale aller Dateien aufheben, mit der App für Mac und Windows
- **Für KIs:** Alles, was in der App von Hand geht, kann eine KI wie Claude über MCP

## Dokumentation

Alles steht in [`docs/`](docs/README.md):

- **Was die App kann:** [Überblick](docs/basics/what-it-can.de-DE.md) und [alle Themen der Hilfe](docs/README.md#hilfe). Dieselben Dokumente zeigt die App unter Einstellungen > Hilfe, in allen Sprachen
- **Wie sie gebaut ist:** [Aufbau](docs/dev/structure.md) und [alle technischen Themen](docs/README.md#technik)
- **Regeln für Änderungen:** [`CLAUDE.md`](CLAUDE.md)
- **Was neu ist:** [`changelog.yaml`](changelog.yaml)
- **Woraus sie besteht:** https://contacts.thomasrosen.me/components/

## Starten

```bash
npm install
npm run dev          # http://localhost:5173, mit einem leeren Adressbuch
npm test             # Logik, wenige Sekunden
npm run test:server  # Zugang und Server
```

Mehr dazu, auch zum Veröffentlichen: [Entwickeln](docs/dev/develop.md).

## Aufbau in einem Satz

Das Adressbuch ist ein Yjs-Dokument. Jedes Gerät hat es in einem eigenen SQLite im Browser, die Cloud in einem Cloudflare Durable Object, Dateien liegen in R2. Derselbe Server-Code (`src/server`) läuft in der Cloud, im Browser und auf dem eigenen Computer.
