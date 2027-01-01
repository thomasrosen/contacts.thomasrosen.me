---
about: Qué es un lugar, cómo surgen de las direcciones, sus categorías y su ubicación.
words: mapa, lugar, dirección, ubicación, calle, ciudad, pueblo, código postal, estado, región, país, categoría, sightseeing, radio, posición, coordenadas, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: map, types, life-story, labels, tidy-up
---
# Lugares

Un lugar es una casa, una calle, un código postal, una ciudad, una región o un país. O un punto con nombre propio, como un mirador. El café que hay ahí es una organización con esa dirección.

## De las direcciones

Cada parte de una dirección es un lugar. “Hauptstraße 5a, 50667 Köln, Alemania” está en:

- Hauptstraße 5a
- Hauptstraße
- 50667 Köln
- Köln
- Alemania

La página de un lugar muestra en qué está, qué hay dentro y todos los que están o estuvieron. Un lugar existe mientras haya una dirección en él. No lo añades ni lo eliminas.

Cambiar una dirección no renombra un lugar: la dirección pasa a estar en otro. Mayúsculas, espacios y “St.” en vez de “Straße” dan igual, todo lo demás no. Si llaman la atención dos formas de escribirlo, como “Koeln” y “Köln”, las [notificaciones](help:tidy-up) preguntan cuál se queda. Las direcciones de la otra se reescriben.

## Categorías, ubicación, notas

Cada lugar puede tener [categorías](help:labels), como “Sightseeing”, además de ubicación y notas. Se quedan en el lugar aunque ya no haya ninguna dirección. Las notificaciones ofrecen entonces eliminarlo.

Las direcciones también tienen ubicación: “Editar”, luego “Añadir campo” > “Ubicación”. Con número de casa, vale para todos los de esa casa.

## Abrir en otros mapas

En cada dirección, también de personas y eventos, y en cada lugar: clic derecho o pulsación larga para abrirlos en Google Maps, Mapas de Apple u OpenStreetMap.

## Añadir lugares

Un enlace compartido de Google Maps o Mapas de Apple se puede pegar en cualquier campo de dirección. Las listas guardadas en Google Maps entran con la [importación](help:import-export).

Contornos y direcciones vienen de OpenStreetMap. Los mapas que miras a menudo se quedan en el dispositivo para cuando no hay internet.

## Para una IA

`get` de un lugar da `level` (parte de la dirección), `liesIn` e `inside`. Las entradas sin `id` aún no están guardadas: `create_place` con `level` y `address` las crea. Las categorías van como `labels`, la ubicación de una dirección como `geo` del campo.
