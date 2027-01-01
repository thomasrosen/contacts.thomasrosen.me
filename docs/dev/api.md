# API und MCP

Für Benutzer: [KI verbinden](../connect/ai.de-DE.md). Die Regeln für neue Aktionen stehen in [`CLAUDE.md`](../../CLAUDE.md).

Eine KI wie Claude kann über MCP im Adressbuch nachschlagen und eintragen: Einstellungen > „Mit KI verbinden“ erstellt einen API-Schlüssel und zeigt, wie es geht. Die Adresse ist `/mcp`.

- **Eine API für alles** (`src/api`): Jede Fähigkeit der App ist dort eine Aktion mit Name, Eingaben und nötigen Rechten. Auf dem Gerät läuft sie ohne Schlüssel und offline (`await contacts('search', { query: 'Anna' })` in der Konsole, `src/api/local.ts`), auf dem Server für einen Schlüssel. Von außen ist sie nicht erreichbar, nur über MCP: `src/server/mcp.ts` macht aus jeder Aktion von selbst ein Werkzeug.
- **In der App** nutzt der [Chat, der Einträge anlegt](ai.md), dieselben Aktionen: `act` in `src/api/local.ts` bekommt dafür `may`, das Rechte ausschließt.
- **API-Schlüssel** (Entwickler-Tools > API-Schlüssel): höchstens ein Quartal gültig, Rechte je Bereich (lesen, schreiben, löschen), handeln als eine Person. Gespeichert wird nur der Hash. Wer einen erstellt hat, wird einen Monat vor dem Ende erinnert.
- **Schlüssel ändert nur die App**: `src/model/apiKeysEdit.ts` läuft nur im Browser, also nach der Anmeldung mit einem Konto. Weder API noch MCP kennen die Schlüssel; ein Test prüft, dass nichts auf dem Server die Datei benutzt.
- **Löschen und Ersetzen** passiert erst im zweiten Schritt: Der erste sagt nur, was passieren würde, und gibt einen Code, der zehn Minuten und nur dafür gilt. Programme, die selbst fragen können, zeigen der Person die Frage direkt. Ob eine KI ohne diese Möglichkeit wirklich gefragt hat, kann der Server nicht wissen: Deshalb darf ein neuer Schlüssel nicht löschen.
- **Neue Kategorien** und alles andere in den Listen (`create_list_entry`) brauchen dieselbe Bestätigung: Gefragt wird bei jeder Aktion mit `preview` (`asks` in `src/api/run.ts`). Auch nebenbei entsteht keine: Bei Adressen von Personen geht nur eine Bezeichnung, die es gibt (`checkAddressLabels` in `src/api/given.ts`). Im Chat der App steht stattdessen der Plan davor.
- **Protokoll zuerst**: Die Hinweise an die KI (`INSTRUCTIONS` in `src/server/mcp.ts`) sagen, dass sie das Gespräch als Dokument oder die Aufnahme mit Transkript ablegt und alles andere damit belegt. Dateien, aus denen sie etwas hat, lädt sie hoch; Webseiten, auf denen sie nachgesehen hat, gibt sie als Quelle mit Link an, und wo es keine Quellen gibt, als Notiz. Texte werden dabei verknüpft, auch Protokolle: Sicheres gleich beim Ablegen, der Rest mit `link_text`, sobald alle angelegt sind. Fehlt so eine Quelle, steht hinter dem Ergebnis höchstens alle 20 Minuten eine Empfehlung. Nur dort trägt sich die KI selbst ein (`madeWith`).
- **Mehreres auf einmal** (`batch`, `src/api/batch.ts`): bis zu 10 Aktionen in einer Anfrage (`MAX_STEPS`), streng nacheinander. Was eine Bestätigung braucht, geht darin nicht, nur einzeln: So gilt ein Ja nie für mehreres. Spätere Schritte können mit `$name` nutzen, was frühere angelegt haben. Ein Fehler hält die anderen nicht auf.
- **Anmelden** geht mit dem Schlüssel im Kopf (`Authorization: Bearer …`) oder über OAuth (`src/server/oauth.ts`), so macht es Claude im Web und auf dem Handy. Zurückgeleitet wird nur zu Claude, ChatGPT und Programmen auf dem eigenen Computer.
- **Nicht dabei**: API-Schlüssel, Sicherungen zurückspielen, Einstellungen des Geräts, KI-Modelle laden, Gesichter erkennen, Dateien über 5 MB und Bilder von Ansichten.

## Hilfe für Menschen und KIs

Die Dokumente in [`docs/`](../README.md) sind die Hilfe der App (`src/help/index.ts`): Einstellungen > Hilfe, in der Suche und hinter den Knöpfen mit dem Fragezeichen (`HelpButton`). Eine KI liest dieselben über `get_help` (`src/api/actions/help.ts`). Die Hinweise in `src/server/mcp.ts` verweisen darauf, damit sie kurz bleiben können.
