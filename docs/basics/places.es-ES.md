---
about: Qué es un lugar, cómo surgen de las direcciones, sus categorías y ubicación y qué muestra el mapa.
words: mapa, lugar, dirección, ubicación, calle, ciudad, pueblo, código postal, estado, región, país, categoría, sightseeing, radio, posición, coordenadas, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: types, life-story, labels, tidy-up, map-sheets, map-move
---
# Lugares y mapa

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

## En el mapa

- Las personas y los lugares son redondos, las organizaciones cuadradas, las fotos están donde se hicieron
- Los lugares y las organizaciones tienen el color y el símbolo de su categoría, o su imagen. En los lugares es una foto vinculada sin personas
- El nombre está a la derecha mientras haya sitio
- Al tocarlo se convierte en un alfiler grande cuya punta señala el punto exacto
- Lo que se solapa forma un grupo. Al tocarlo, se acerca
- Clic derecho o pulsación larga > “Mostrar todo” muestra lo que hay en un radio, también como filtro
- En el campo de búsqueda eliges qué ver

Los lugares pálidos y discontinuos solo están ahí aproximadamente. “Mover” fija el punto exacto.

## Añadir lugares

Un enlace compartido de Google Maps o Mapas de Apple se puede pegar en cualquier campo de dirección. Las listas guardadas en Google Maps entran con la [importación](help:import-export).

Contornos y direcciones vienen de OpenStreetMap. Los mapas que miras a menudo se quedan en el dispositivo para cuando no hay internet.

## Para una IA

`get` de un lugar da `level` (parte de la dirección), `liesIn` e `inside`. Las entradas sin `id` aún no están guardadas: `create_place` con `level` y `address` las crea. Las categorías van como `labels`, la ubicación de una dirección como `geo` del campo.
