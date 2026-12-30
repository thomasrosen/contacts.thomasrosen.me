---
about: Was mit Verbindungen passiert, wenn Personen in einen Bereich kommen, und wer ihre Kategorie sieht.
words: Bereich, Bereiche, Verbindung, Verbindungen, mitnehmen, Kategorie, verborgen, sichtbar, ist verbunden mit, teilen
tools: add_to_area, take_out_of_area
see: area-entries, areas, connections, labels
---
# Verbindungen in Bereichen

Eine [Verbindung](help:connections) gehört zu zwei Seiten. Sie liegt mit allem, was an ihr steht, in den Bereichen beider Seiten.

- Wer eine Person oder Organisation in einen Bereich legt, nimmt alle ihre Verbindungen mit. „Verbindungen mitnehmen“ steht unter den Bereichen und ist immer angekreuzt. Ohne den Haken bleiben sie, wo sie sind.
- Ist die andere Seite nicht im Bereich, ragt die Verbindung hinein: Man sieht, dass es sie gibt und was an ihr steht, aber nicht, zu wem sie führt. Im Graphen endet sie an einem leeren Kreis.
- Wird jemand herausgenommen, bleibt die Verbindung, solange die andere Seite noch im Bereich ist. Weg ist nur, was über die herausgenommene Person dasteht. Trägt dort wieder jemand etwas zu ihr ein, füllt sich der leere Kreis.

Eine KI nimmt sie mit `add_to_area` ebenso mit, außer mit `connections: false`, und bekommt gesagt, welche es waren.

## Kategorien

Eine eigene [Kategorie](help:labels) kommt nicht von selbst mit. Liegt sie nicht im Bereich, steht dort nur „ist verbunden mit“. Rolle, Zeitraum und Notizen der Verbindung sind trotzdem zu sehen. Die mitgelieferten Kategorien wie „kennt“ oder „ist Elternteil von“ sehen immer alle. In welchem Bereich eine Kategorie liegt, zeigt ihr Quadrat unter Einstellungen > Kategorien.
