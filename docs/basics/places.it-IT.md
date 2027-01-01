---
about: Cos’è un luogo, come nasce dagli indirizzi, le sue categorie e la sua posizione.
words: mappa, luogo, indirizzo, posizione, via, strada, città, CAP, regione, provincia, paese, categoria, sightseeing, raggio, coordinate, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: map, types, life-story, labels, tidy-up
---
# Luoghi

Un luogo è una casa, una via, un CAP, una città, una regione o un paese. O un punto con un nome proprio, come un belvedere. Il caffè che si trova lì è un’organizzazione con quell’indirizzo.

## Dagli indirizzi

Ogni parte di un indirizzo è un luogo. “Hauptstraße 5a, 50667 Köln, Germania” si trova in:

- Hauptstraße 5a
- Hauptstraße
- 50667 Köln
- Köln
- Germania

La pagina di un luogo mostra dove si trova, cosa contiene e chi c’è o c’era. Un luogo esiste finché vi si trova un indirizzo. Non lo aggiungi e non lo elimini.

Cambiare un indirizzo non rinomina un luogo: l’indirizzo si trova allora in un altro. Maiuscole, spazi e “St.” invece di “Straße” non contano, tutto il resto sì. Quando si notano due grafie, come “Koeln” e “Köln”, le [notifiche](help:tidy-up) chiedono quale resta. Gli indirizzi dell’altra vengono riscritti.

## Categorie, posizione, note

Ogni luogo può avere [categorie](help:labels), come “Sightseeing”, una posizione e note. Restano al luogo anche quando non vi si trova più alcun indirizzo. Le notifiche propongono allora di eliminarlo.

Anche un indirizzo ha una posizione: “Modifica”, poi “Aggiungi campo” > “Posizione”. Con il numero civico vale per tutta la casa.

## Aprire in altre mappe

Su ogni indirizzo, anche di persone ed eventi, e su ogni luogo: clic destro o pressione lunga per aprirlo in Google Maps, Mappe di Apple o OpenStreetMap.

## Aggiungere luoghi

Un link condiviso da Google Maps o Mappe di Apple si può incollare in ogni campo indirizzo. Gli elenchi salvati in Google Maps entrano con l’[importazione](help:import-export).

Contorni e indirizzi vengono da OpenStreetMap. Le mappe che guardi spesso restano sul dispositivo per quando non c’è internet.

## Per un’IA

`get` di un luogo dà `level` (parte dell’indirizzo), `liesIn` e `inside`. Le voci senza `id` non sono ancora salvate: `create_place` con `level` e `address` le crea. Le categorie vanno in `labels`, la posizione di un indirizzo in `geo` del campo.
