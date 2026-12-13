# Kontakte – Prototyp

Gemeinsames Beziehungs-Adressbuch: lokal-first (Yjs + IndexedDB), Sync über ein Cloudflare Durable Object, offline-fähige PWA.

## Struktur

- `worker/index.ts` – Cloudflare Worker + Durable Object `AddressBook` (Yjs-Relay ohne Dokument im Speicher, SQLite: `chunks` + `pending`)
- `src/model/schema.ts` – Datenmodell (Feldnamen nach vCard 4.0), Merge-Regeln
- `src/model/ops.ts` – alle Änderungen am Dokument (anlegen, verbinden, Soft-Delete …)
- `src/model/vcard.ts` – vCard-4.0-Export
- `src/model/sync.ts` – IndexedDB-Persistenz + WebSocket-Provider
- `src/model/conflicts.ts` – bei gleichzeitigen Änderungen eines Felds landet der überschriebene Wert in dessen Historie
- `src/components/` – UI (shadcn/ui): Liste (virtualisiert), Graph (Canvas; Layout mit d3-force im Web Worker `graphLayout.worker.ts`), Editoren; Notizen mit CodeMirror (`NoteEditor.tsx`: Cursor der anderen, Markdown fett/kursiv), wer gerade in welchem Feld ist (`FieldPeople.tsx`)

Schnell bleiben bei vielen Kontakten: Verbindungen, Namen und Listen über das ganze Adressbuch kommen aus einem Index in `ops.ts` (`docIndex`, `memoDoc`), der aus den Änderungen nachgeführt wird. Liste und Graph zeichnen gebündelt neu (`useDocVersion` mit `throttleMs`), nur die Editoren sofort.

## Lokal

```bash
npm install
npm run dev        # http://localhost:5173 – Worker + DO laufen lokal in workerd
```

Zweites „Gerät“ simulieren: http://b.localhost:5173 (eigener Speicher).
Offline/PWA testen: `npm run build && npm run preview`, Seite laden, Server stoppen, neu laden.

## Deploy (Cloudflare Workers Free)

Automatisch: jeder Push auf `main` deployt per GitHub Action (`.github/workflows/deploy.yml`)
nach https://contacts.thomasrosen.me. Manuell neu starten: Actions → Deploy → „Run workflow“.

Benötigtes GitHub-Secret (Settings → Secrets and variables → Actions):
- `CLOUDFLARE_API_TOKEN` – Cloudflare API-Token (Vorlage „Edit Cloudflare Workers“)

Die Account-ID steht in `wrangler.jsonc`.

Das App-Passwort `ACCESS_KEY` liegt als Secret direkt beim Worker (einmalig per `npx wrangler secret put ACCESS_KEY`)
und bleibt bei Deploys erhalten.

Manuell vom eigenen Rechner: `npx wrangler login && npm run deploy`

Backup vom Server: `GET /parties/address-book/main/backup?key=<ACCESS_KEY>`
