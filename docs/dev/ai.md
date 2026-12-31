# KI

Für Benutzer: [KI verbinden](../connect/ai.de-DE.md), [Apple Intelligence auf dem Mac](../connect/apple.de-DE.md), [Automatisch per Chat](../basics/chat.de-DE.md). Wie eine KI von außen ins Adressbuch kommt: [API und MCP](api.md).

Alles in der App funktioniert ohne KI, sie ergänzt nur. Was andere Teile der App aufrufen, steht in `src/model/ai.ts`: `readFacts` (Sätze lesen), `readSearch` (Suchen übersetzen), `readImage` (Bilder), `transcribe` (Ton, auf Wunsch mit Sprechern), `embed` und `similar` (Ähnliches finden). Ohne Antwort werfen sie einen `AiError` mit Grund und Zeitpunkt; `catchUp` holt Arbeit nach, sobald es wieder geht. Anweisungen, Formulare und Prüfung der Antworten sind für alle Anbieter gleich (`src/model/aiTasks.ts`).

Einen Fakt liest das erste, das passt (`readOpen` in `src/model/factAi.ts`): Apples Modell auf einem Mac, wenn er einfach und auf Englisch ist, dann das Modell auf dem Gerät, wenn es geladen ist, sonst die Cloud. Suchen gehen immer in die Cloud.

Anbieter, die Reihenfolge in der Cloud steht in `ORDER` in `src/server/ai.ts`:
- **Eigenes Modell** auf einem Computer mit dem Archiv (`speech` in seinen Einstellungen, `src/archive/speech.ts`): schreibt nur auf, was gesagt wird. Kostenlos, ohne Grenze, nichts verlässt den Computer. Die App fragt zuerst jeden angemeldeten Server danach (`listener` in `src/model/ai.ts`)
  - Jeder Server sagt unter `/api/ai/status`, ob auf ihm Modelle laufen können (`runs`) und welche (`models`). Ja sagt nur, wer im Startskript `MODELS` mitbringt: das Archiv, Cloudflare nicht. `POST /api/ai/models` lädt oder entfernt eines, ohne Neustart (`Ears`). Die App bietet es dort an, wo es gebraucht würde (`src/components/ModelOffer.tsx`), und unter Entwickler-Tools > KI
- **Apple auf einem Mac** (`src/archive/apple.ts`, `desktop/mac/Model.swift`): Die Desktop-App auf einem Mac mit macOS 27 und eingeschalteter Apple Intelligence fragt dessen eigenes Modell. Kostenlos, ohne Tagesmenge, ohne Internet, und nichts davon verlässt den Mac. Niemand muss etwas einrichten.
  - **Nur einfache Fakten auf Englisch:** was jemand mag, nicht verträgt, will, kann oder hat (`isSimple` in `src/model/aiTasks.ts`, `isEnglish` in `src/i18n/detect.ts`, im Zweifel nein). Gemessen auf einem Mac mit macOS 27.3: 23 solche Sätze, je etwa 0,4 Sekunden. Falsch waren nur Verneinungen wie „Has no car“ und „vegan“, die bekommt es deshalb nicht. Mit allen Etiketten von `factsTask` las es auch Englisch meistens falsch, und 3 von 4 Suchen.
  - Es bekommt dafür eine eigene, viel kürzere Frage (`simpleTask`), einen Satz auf einmal. Steht etwas in der Antwort nicht im Satz, zählt sie gar nicht (`checkSimple`), und das nächste Modell liest ihn.
  - Es steht nicht in `ORDER`: Die App fragt mit `?at=home`, dann antwortet nur das Modell dieses Computers (`factsAtHome` in `src/model/ai.ts`). Das geht bei jedem Mac, bei dem die App angemeldet ist, auch vom iPhone im selben Netz.
  - Gefragt wird es über das Swift-Programm in der App. Der Befehl `fm` von macOS 27 kann dasselbe, verlangt aber auf jedem Mac einmal `sudo fm license`, deshalb nicht der.
  - Nicht für Bilder, Ton und Ähnlichkeit. Bilder gingen erst mit Xcode 27, das GitHub nur auf den oft belegten Macs mit Apple-Chip hat.
- **Cloudflare Workers AI** (Binding `AI`, ohne Schlüssel): 10.000 Neuronen am Tag kostenlos, danach im Free-Plan ein Fehler bis 0 Uhr UTC. Cloudflare speichert die Inhalte nicht, garantiert die Verarbeitung aber nicht in der EU.
- **Claude**: nur mit einem Schlüssel von Anthropic ([in der App eingetragen](../connect/claude-key.de-DE.md) oder als Secret `ANTHROPIC_API_KEY`), und nur wenn Cloudflare nicht kann. Kostet Geld. Nicht für Ton und Ähnlichkeit.
- **Auf dem Gerät** (`src/model/aiLocal.ts`), nur in der installierten App und nur nach Nachfrage, beide getrennt zu laden:
  - Fakten lesen: GLiNER 2.5 (273 MB, auf jedem Gerät ohne Grafikkarte). Findet Personen, Organisationen, Orte und Dinge im Satz. Ist es geladen, geht kein Fakt mehr an Cloudflare oder Claude.
  - Ähnlichkeit von Texten: dasselbe Modell wie bei Cloudflare (235 MB), braucht WebGPU.

Zum Ausprobieren gibt es das AI-Playground (Einstellungen, Entwickler-Tools; `src/components/AiPlayground.tsx`): jedes Modell einzeln fragen, auch mit genau der Anfrage eines Fakts, und seine Limits sehen. Es fragt über `/api/ai/plain` immer nur den gewählten Anbieter und zeigt dessen Fehler im Wortlaut. „Apple“ fragt dort den Mac, bei dem die App angemeldet ist.

Lokal läuft Workers AI nicht mit. Mit `wrangler login` und `CLOUDFLARE_AI=1 npm run dev` wird das echte benutzt, auf Kosten der Tagesmenge.

## Der Chat, der Einträge anlegt

- **Wer was tut**: Die Schleife läuft im Browser (`src/model/chat.ts`), mit denselben Aktionen wie MCP (`src/model/chatTools.ts`, über `act` in `src/api/local.ts`), als die angemeldete Person. Der Server gibt nur weiter (`chat` in `src/server/ai.ts`, `POST /api/ai/chat`): Er prüft die Anmeldung, bestimmt Modell und Länge und reicht die Antwort als Stream durch, in der Form von Anthropics API. Das SDK setzt sie im Browser zusammen
- **Modell**: `CHAT_MODEL` in `src/server/ai.ts`, Aufwand „medium“ in `startChat`. Nicht teurer wählen als Opus mit „medium“
- **Schlüssel**: Immer direkt zu Anthropic, nie über das AI Gateway von Cloudflare. Der [Super-Admin trägt ihn ein](../connect/claude-key.de-DE.md) (`src/components/ClaudeKey.tsx`, `/api/ai/key`). Er liegt in `meta` des Servers (`claudeKey` in `src/server/book.ts`), nicht im Adressbuch, also weder im Abgleich noch in Sicherungen, und geht vor dem Secret `ANTHROPIC_API_KEY`. Der Server gibt nur die letzten 4 Zeichen heraus. Für API-Schlüssel und MCP gibt es ihn nicht
- **Welcher Server**: `src/model/chatReady.ts` fragt alle, an denen jemand angemeldet ist, und nimmt den ersten, bei dem es geht. Eine Unterhaltung bleibt bei ihrem
- **Nur zu sehen, wenn es geht**: `GET /api/ai/chat` sagt, ob Claude antwortet. Ob Guthaben da ist, lässt sich nicht abfragen, deshalb fragt der Server (`chatReady`) nach einem einzigen Wort und merkt sich ein Ja 6 Stunden, ein Nein eine Minute. Die App (`src/model/chatReady.ts`) zeigt den Eintrag im Plus-Menü nur bei einem Ja. Der Stand steht auch unter Entwickler-Tools > KI, der Grund für ein Nein in den Logs des Servers
- **Erst zeigen, dann schreiben**: Was schreibt, wird abgelehnt, bis `show_plan` gezeigt und beantwortet ist. Das prüft der Code, nicht das Modell. Aktionen mit `danger` und Rechte an Bereichen gibt es dort gar nicht
- **Quellen**: Beim Senden werden zuerst Aufnahme, Transkript, Bilder und das Gespräch gespeichert. `sourced` hängt Aufnahme, Transkript und Gespräch an alles, was `sources` kennt, auch wenn das Modell es vergisst. Bilder nennt das Modell selbst
- **Verlauf nur anhängen**: Claude prüft, dass nichts Früheres geändert wurde, auch nicht seine Denkblöcke. Deshalb stehen Datum und Person in der Nachricht und nicht in `CHAT_SYSTEM`, das wie die Werkzeuge immer gleich bleibt (Cache)
- **Mitschreiben beim Sprechen** (`src/model/chatHear.ts`, `src/components/chat/voice.ts`): Der Ton wird in der letzten Pause geschnitten. Was fertig ist, bleibt stehen, der Rest ist vorläufig (grau) und wird neu gelesen. Es fragt dieselben Dienste wie `transcribe`
- **Test**: `tests/app/chat.spec.ts` spielt Mikrofon, Transkript und Claude vor, `tests/model/chat.test.ts` prüft Quellen, Sperre und Schnitt
