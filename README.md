# Kontakte – Prototyp

Gemeinsames Beziehungs-Adressbuch: lokal-first (Yjs + IndexedDB), Sync über ein Cloudflare Durable Object, offline-fähige PWA.

## Struktur

- `worker/index.ts` – Cloudflare Worker + Durable Object `AddressBook` (Yjs-Server, SQLite: `snapshot` + `updates`)
- `src/model/schema.ts` – Datenmodell (Feldnamen nach vCard 4.0), Merge-Regeln
- `src/model/ops.ts` – alle Änderungen am Dokument (anlegen, verbinden, Soft-Delete …)
- `src/model/vcard.ts` – vCard-4.0-Export
- `src/model/sync.ts` – IndexedDB-Persistenz + WebSocket-Provider
- `src/components/` – UI (shadcn/ui): Liste, Graph (d3-force), Editoren

## Lokal

```bash
npm install
npm run dev        # http://localhost:5173 – Worker + DO laufen lokal in workerd
```

Zweites „Gerät“ simulieren: http://b.localhost:5173 (eigener Speicher).
Offline/PWA testen: `npm run build && npm run preview`, Seite laden, Server stoppen, neu laden.

## Deploy (Cloudflare Workers Free)

```bash
npx wrangler login
npx wrangler secret put ACCESS_KEY   # gemeinsames Passwort, sonst ist die App offen
npm run deploy                       # → https://contacts.<account>.workers.dev
```

Backup vom Server: `GET /parties/address-book/main/backup?key=<ACCESS_KEY>`
