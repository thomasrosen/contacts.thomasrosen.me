# Fakten

Für Benutzer: [Fakten](../basics/facts.de-DE.md), [Erwähnungen](../formats/mentions.de-DE.md). Welche KI einen Satz liest: [KI](ai.md).

Ein Fakt ist ein Ding der Art `fact` (`src/model/facts.ts`, Oberfläche in `src/components/facts/`). Neben dem Satz steht, was darin erkannt wurde: um wen es geht, wer oder was genannt ist, die Haltung (mag, mag nicht, verträgt nicht, wünscht sich, kann) und die Zeit.

## Lesen

- Zuerst liest `src/model/factRead.ts` auf dem Gerät, sofort und auch offline, mit den Namen aus dem Adressbuch (`src/model/factNames.ts`). „Ich“ ist, wer schreibt
- Danach etikettiert eine KI jeden neuen Satz (`src/model/factAi.ts`), offline später. Sie schreibt nur den Satz zurück, mit Etiketten an den Wörtern: `[Thomas|person|1] [hat|has] ein [Kind|child] namens [Peter|person]` (`LABELS` in `src/model/aiTasks.ts`)
- Wer zu wem gehört, rechnet die App daraus aus (`src/model/factRelations.ts`). Übliche Sätze erkennt sie auch ohne KI
- Gemeint sind oft Menschen ohne Namen („sein“, „Annas Eltern“, „der Chef“): Verwandte kennt die App aus den Verbindungen, bei gleichen Namen nimmt sie, mit wem man am meisten zu tun hat, sonst fragt sie
- Zeitangaben liest `src/model/factWhen.ts` („3. Mai 2024“, „seit 2021“, „nächsten Sommer“). Ungenaue werden zu dem Zeitraum, den sie meinen („Anfang 2027“ ist Januar bis März 2027). Ein eigenes Datum hat ein Fakt nicht
- Wörter können auch ein Datum von jemandem meinen (`src/model/factDates.ts`): „Bis zur Geburt von Anna“. Der Fakt folgt dann diesem Datum, wenn es sich ändert
- Orte muss niemand anlegen (`src/model/factPlaces.ts`): Alles, was in einer Adresse steht, dazu alle Länder und Bundesländer, ist verknüpfbar. Im Fakt steht dafür eine ID wie `adr:locality|DE|Köln`
- Was jemand mag oder nicht mag, liest die App nur für Fragen in der Suche und für die Relevanz mit. Zu sehen oder einzustellen ist es bewusst nirgends

## Vorschläge und Offenes

- Was noch nicht im Adressbuch steht, schlägt die App unter dem Fakt vor (`suggestionsOf` in `facts.ts`): neue Personen, Organisationen und Orte gleich mit ihrer Verbindung, Adressen, Geburtstage, Telefonnummern und Termine. Angelegt wird erst bei „Ja“, und der Fakt ist dann die Quelle davon (`fact` in `src/model/sources.ts`)
- Ist nach dem Abschicken etwas offen, geht der Fakt gleich als Dokument auf. Offene Wörter sind orange gepunktet, die orangen Zahlen (`src/model/factNumbers.ts`) sagen, welche Wörter ein Vorschlag meint
- Das Feld oben fügt nur hinzu und speichert sofort, auch wenn der Satz mit „?“ endet. Fragen beantwortet die Suche
- Geändert wird ein Fakt nur als Dokument, siehe unten. Ein Editor in der Zeile oder in einem eigenen Fenster kommt nicht zurück

## Fakt und Dokument

Jeder Fakt ist auch ein Dokument (`props.fact`, dieselbe ID) mit demselben Format wie alle Texte (`src/model/factText.ts`): `@{ID|Annas Eltern} mögen Oliven`. So gibt es für Fakten Fassungen und Notizen, und wer genannt ist, steht mit allen anderen Erwähnungen in einer Tabelle.

- Was aus dem Satz gelesen wurde (Beziehungen, Zeiten, Offenes), bleibt im Adressbuch, damit alles offline geht
- Geschrieben wird er im selben Editor wie jeder Text (`FactDocument.tsx` um `doc/TextEditor.tsx`). `readWritten` liest bei jedem Buchstaben mit, ohne etwas zu speichern; was gelesen wurde, steht als `marks` im Text. Wer ausdrücklich gemeint ist, wird zu `@{ID|Wörter}`, „niemand“ steht nur am Fakt
- Die Ansicht überträgt den Text selbst in den Fakt (`writeSource`): anderthalb Sekunden nach dem letzten Buchstaben, beim Verknüpfen und beim Schließen. So geht es auch offline. Der Server findet dann beides gleich vor und ändert nichts
- Unter Fakten, Notizen und Dokumenten steht dasselbe (`doc/TextFoot.tsx`): wozu es gehört, wer es wann geschrieben hat, in welchem Bereich es liegt. Nur Fakten haben darüber Fragen und Vorschläge
- Der Server gleicht beide ab (`src/server/facts.ts`), wie bei Notizen: in beide Richtungen, auch beim Löschen. Das Dokument gewinnt, wenn sich beide geändert haben
- Unter „Dateien“ stehen Fakten nicht
- Fakten gehen auch an Fotos, Videos und Dokumenten (ihre ID steht als `media:…` im Fakt), an Verbindungen (Fakten, die beide nennen) und an Kategorien

## Reihenfolge

Sortiert wird nach Relevanz, Hinzugefügt, Geändert oder Alphabet, überall gleich (`src/model/factOrder.ts`). Relevant ist dasselbe wie überall ([Aufbau](structure.md#relevanz)). Nur Fakten haben dazu: Nennt einer zwei, die sich bald treffen, oder einen Wunsch vor einem Geburtstag, steht er weiter oben. Seiten zeigen die ersten fünf.

## Dinge und Themen

Was sonst genannt wird, ist ein Ding (Art `topic`, `src/model/topics.ts`). Auf seiner Seite lässt es sich umbenennen und zusammenlegen, auf Fotos kann man es markieren. Was für ein Ding es ist (Buch, Hobby), steht bewusst nirgends. Ein Ding oder ein Ort, der nur ein Name ist („Köln“), zählt als derselbe.
