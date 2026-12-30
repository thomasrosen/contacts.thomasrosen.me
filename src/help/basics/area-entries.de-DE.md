---
about: In welchen Bereichen ein Eintrag liegt: das Quadrat am Eintrag, ihn in einen weiteren Bereich legen oder herausnehmen, wohin Neues kommt.
words: Bereich, Bereiche, Quadrat, Zeichen, Farbe, mehrere Bereiche, teilen, herausnehmen, hinzufügen, Eintrag, zweimal
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-graph, ai
---
# Einträge in Bereichen

Was [Bereiche](help:areas) sind und wer darin was darf, steht dort. Hier geht es um den einzelnen Eintrag.

Neben jedem Eintrag und neben dem Namen steht ein kleines Quadrat in der Farbe seines Bereichs. Bei mehreren Bereichen liegen mehrere übereinander. Ein Tipp darauf öffnet die Auswahl: Ankreuzen legt den Eintrag auch in diesen Bereich, das Kreuz wegnehmen nimmt ihn dort heraus. Das Quadrat neben dem Namen gilt für alles, was dazu eingetragen ist.

- In einem Bereich bleibt ein Eintrag immer. Wer ihn überall heraushaben will, löscht ihn.
- Wer mehrere Bereiche eines Eintrags sieht, sieht ihn einmal, und eine Änderung gilt in allen. Wer nur einen sieht, ändert nur dort. Dann steht er für die anderen zweimal da.
- Eine einzelne Telefonnummer in einem Bereich, in dem der Name nicht steht, zeigt die Person dort ohne Namen.
- Wer nur in einem Bereich ist, sieht keine Quadrate.
- Mehrere auf einmal: Personen auswählen (lange drücken, Befehlstaste und Klick, oder in Graph, Stammbaum und Organigramm mit der Maus ein Rechteck ziehen, auf der Karte mit der Umschalttaste). Ihr Menü hat „Zu Bereich hinzufügen“ mit allen Bereichen und „Neuer Bereich“.

Eine KI fragt mit `get_areas_of`, wo etwas liegt, und ändert es mit `add_to_area` und `take_out_of_area`: ohne `field` für alles, was dazu eingetragen ist, mit `field` für einen Eintrag.

## Wohin Neues kommt

Ein Eintrag zu jemandem, der schon in Bereichen steht, in denen du bearbeitest, kommt in alle diese Bereiche. Eine neue Verbindung kommt in die Bereiche beider Seiten. Alles andere kommt in den Bereich, der unter „Neues kommt in“ gewählt ist: ohne Auswahl ins Adressbuch, wenn du dort bearbeitest, sonst in deinen eigenen. Wer nur liest, trägt also in den eigenen Bereich ein.
