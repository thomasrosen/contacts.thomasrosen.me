---
about: Qué pasa con las conexiones cuando unas personas entran en un área y quién ve su categoría.
words: área, áreas, conexión, conexiones, llevar, categoría, oculta, visible, está conectado con, compartir
tools: add_to_area, take_out_of_area
see: area-entries, areas, connections, labels
---
# Conexiones en áreas

Una [conexión](help:connections) pertenece a dos lados. Con todo lo anotado en ella, está en las áreas de ambos lados.

- Al poner una persona u organización en un área se llevan todas sus conexiones. “Llevar también las conexiones” está debajo de las áreas y siempre viene marcado. Sin la marca se quedan donde están.
- Si el otro lado no está en el área, la conexión asoma en ella: se ve que existe y qué hay anotado en ella, pero no a quién lleva. En el grafo termina en un círculo vacío.
- Al sacar a alguien, la conexión se queda mientras el otro lado siga en el área. Solo desaparece lo anotado sobre la persona sacada. Si alguien vuelve a anotar algo sobre ella allí, el círculo vacío se llena.

Una IA también las lleva con `add_to_area`, salvo con `connections: false`, y se le dice cuáles fueron.

## Categorías

Una [categoría](help:labels) propia no va sola. Si no está en el área, allí solo pone “está conectado con”. El rol, el periodo y las notas de la conexión se ven igualmente. Las categorías incluidas, como “knows” o “is a parent of”, las ven siempre todos. En qué área está una categoría lo muestra su cuadrado en Ajustes > Categorías.
