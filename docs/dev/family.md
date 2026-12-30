# Familie

Für Benutzer: [Stammbaum und Verwandtschaft](../basics/family.de-DE.md). Grundlage sind nur die Arten der Kategorien ([Personen und Verbindungen](people.md#kategorien)): Elternteil und Kind, Geschwister, Verwandt, Paar.

## Verwandtschaftsgrad

Sind zwei Personen ausgewählt oder ihre Verbindung offen, zeigt „Verwandtschaft“, wie sie verwandt sind (`relationOf` in `src/model/kinship.ts`, Anzeige in `src/components/KinshipInfo.tsx`).

- Elternteil und Kind ergeben die Generationen, Geschwister stehen für gemeinsame Eltern, ein Paar (nicht beendet) für angeheiratete Verwandte
- Gesucht wird der nächste gemeinsame Vorfahre. Daraus folgen der Name (Enkelkind, Halbgeschwister, Großonkel, Cousin oder Cousine n. Grades, versetzt …) und der Grad nach § 1589 BGB (Generationen hoch und wieder runter)
- Angeheiratet ist ein Partner-Schritt: Schwiegerelternteil, Schwiegerkind, Schwager oder Schwägerin, Stiefelternteil, Stiefkind, sonst „… (angeheiratet)“
- Geht es nur über mehrere Paare oder mit Verwandten auf beiden Seiten, sucht `farWay` den Weg mit den wenigsten Paaren (auch frühere und Eltern eines gemeinsamen Kindes) und zeigt jeden Schritt. Dafür gibt es ein Wort (Stiefgeschwister, Schwippschwager, Gegenschwiegereltern) oder „verschwägert“
- Ohne bekannten Weg steht „Cousin/Cousine unbekannten Grades“ da

## Stammbaum

`src/components/FamilyTree.tsx`, wer gezeigt wird und die Linien in `src/model/familyTree.ts`, wer wo steht in `src/model/treeArrange.ts`.

**Wer dazugehört**

- Eine Familie ist alles, was über Elternteil und Kind, Geschwister, Verwandt oder Paar (nicht beendet) zusammenhängt, auch ein Paar allein. Ex und Dates zählen nicht dazu
- Sie heißt nach ihren häufigsten Nachnamen. Oben wählt man sie aus, die größte zuerst
- Stiefeltern, Adoptiv- und Pflegeeltern werden nie eingetragen: Wer mit einem Elternteil zusammen ist, ohne selbst Elternteil zu sein, bekommt eine gestrichelte Linie zum Kind. Sie verschiebt niemanden
- Geschwister ohne bekannte Eltern bekommen ein gemeinsames „Unbekannt“-Elternteil. Geschwister, bei denen nur einer Eltern hat, hängen gestrichelt an denselben
- „Verwandt“ steht nur da, solange nicht klar ist, wie: nach Geburtsjahr und Nachname als Elternteil oder Geschwister vermutet (gestrichelt), sonst eine gestrichelte Linie in derselben Generation

**Anordnung**

- Jede Generation ist eine Zeile, die neueste unten („Generation 0“, darüber −1, −2 …). Links stehen Nummer, erstes und letztes bekanntes Geburtsjahr und der Name der Jahrgänge
- Generationen richten sich nur nach den Verbindungen: Die Summe aller Abstände zwischen Eltern und Kindern wird so klein wie möglich (Network Simplex). Partner und gemeinsame Eltern teilen sich eine Zeile
- Partner stehen nebeneinander mit einer Linie (Art und Jahre darüber, ungefähre mit „≈“). Kinder hängen an der Mitte ihrer Eltern, bei Eltern, die nicht alle zusammen sind, an einer Leiste darunter
- Die Reihenfolge in jeder Zeile wird so gewählt, dass sich möglichst wenige Linien kreuzen und die Wege kurz sind
- Linien verschiedener Eltern liegen nie aufeinander. Geht eine über mehrere Generationen, bekommt sie in den Zeilen dazwischen einen eigenen Platz. Geschwister teilen sich eine Linie, Halbgeschwister bekommen eigene
- Wo sich Linien kreuzen, die nichts miteinander zu tun haben, macht die waagerechte einen kleinen Bogen (`addHops`), wenn Platz ist
- Alle Linien haben dieselbe deckende Farbe (`--tree-line`), damit sie an Verbindungsstellen durchgehend aussehen
- Lange Namen brechen um, abgeschnitten wird keiner (`src/lib/textWidth.ts`)
- Drei oder mehr, die alle miteinander zusammen sind, stehen um eine gemeinsame Mitte (`circlesIn` in `familyTree.ts`, `aroundMiddle` in `treeArrange.ts`). Ihre Linien laufen in einer ausgefüllten Form zusammen, gemeinsame Kinder hängen unten daran. Fehlt bei dreien eine der Verbindungen, stehen sie in einer Reihe

**Bedienen**

- Ein Klick auf eine Linie öffnet die Verbindung, ein Klick auf „Unbekannt“ fügt das Elternteil hinzu
- Ist eine Person offen oder ausgewählt, treten alle anderen zurück, außer Eltern, Geschwistern, Kindern und Partnern (`--tree-far` in `src/index.css`). Bei mehreren Ausgewählten wird der Weg zwischen ihnen blau (`src/model/treeWay.ts`)
- Rechtsklick oder langes Drücken fügt Eltern, Geschwister, Partner und Kinder hinzu (`src/components/TreeAdd.tsx`, `src/model/relatives.ts`). Grenzen gibt es keine, auch ein drittes Elternteil geht
- Ändert sich etwas, bewegen sich Personen und Linien an ihren neuen Platz (`src/components/useTreeMotion.ts`). Die bisherige Reihenfolge bleibt, solange eine neue nicht deutlich besser ist
- „Ansicht“: vergangene Paare (gestrichelt) und Dates (Paar-Kategorien mit „date“ im Namen, gepunktet) dazuschalten, Stiefeltern und das Hervorheben naher Verwandter
- Verschieben und Zoomen: `src/hooks/usePanZoom.ts`, wie im Organigramm
- Bei Paaren stehen auf der Verbindung die gemeinsamen Kinder. Ein dort hinzugefügtes Kind bekommt beide als Eltern (`src/components/CoupleChildren.tsx`)

**Exportieren** (`src/treeExport/`): die ganze Familie, wie sie gezeichnet ist, als PDF auf einer A4-Seite (auch mit hohem Kontrast), JPG hell oder dunkel. `scene.ts` macht aus dem Layout eine Liste von Formen, `image.ts` malt sie auf ein Canvas, `pdf.ts` schreibt sie mit pdfkit (erst dann geladen). Linien und Schrift bleiben Vektoren und Text. Das PDF ist für Screenreader getaggt. Wer im Stammbaum etwas am Aussehen ändert (`FamilyTree.tsx`), ändert es auch in `scene.ts`.

## Aufräumen

Benachrichtigungen > „Verwandtschaften“ (`src/components/KinshipCleanup.tsx`, `src/model/kinship.ts`):

- Verbindungen der Art `relative` zu Geschwistern oder Elternteil und Kind machen, als Vorschlag nach Geburtsjahr und Nachname
- Verbindungen entfernen, die nichts Neues sagen: „verwandt“, wenn schon klar ist, wie (`knownKin`: blutsverwandt oder über ein Paar dazwischen, außer Stiefeltern), und Geschwister, die sich schon aus einem gemeinsamen Elternteil ergeben
