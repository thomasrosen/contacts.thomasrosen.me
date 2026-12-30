---
about: En qué áreas está una anotación: el cuadrado junto a ella, ponerla en otra área o sacarla, adónde va lo nuevo.
words: área, áreas, cuadrado, signo, color, varias áreas, compartir, sacar, añadir, anotación, dos veces, lo nuevo va a, evento, lugar, hecho, conexión, categoría
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Anotaciones en áreas

Qué son las [áreas](help:areas) y quién puede hacer qué en ellas se explica allí. Aquí se trata de una sola anotación.

Junto a cada anotación y junto al nombre hay un cuadrado pequeño del color de su área. Con varias áreas hay varios, uno sobre otro. Al tocarlo se abre la selección: marcar un área pone la anotación también allí, desmarcarla la saca de allí. El cuadrado junto al nombre vale para todo lo anotado sobre ello. También está en eventos, lugares, hechos, conexiones y categorías. En la selección un símbolo muestra qué puedes hacer en el área: leer, editar o moderar. Donde solo lees, aparece en gris.

- Una anotación siempre se queda en un área. Para sacarla de todas, elimínala.
- Al sacar a alguien de un área se elimina lo que solo está anotado allí.
- Quien ve varias áreas de una anotación la ve una vez, y un cambio vale en todas. Quien ve solo una la cambia solo allí. Entonces las demás personas la ven dos veces.
- Un solo número de teléfono en un área donde no está el nombre muestra allí a la persona sin nombre.
- Quien está en una sola área no ve cuadrados.
- Varias a la vez: selecciona personas. Su menú tiene “Áreas”, con “Área nueva” al final. Una marca significa que todas están dentro. Marcar las pone a todas, quitar la marca las saca a todas. Si solo están algunas, lo indica, y “Sacar” vale para esas. Cómo se hace con el ratón: [Áreas en el grafo](help:area-graph). Qué pasa con las conexiones: [Conexiones en áreas](help:area-links).

Una IA pregunta con `get_areas_of` dónde está algo y lo cambia con `add_to_area` y `take_out_of_area`: sin `field` para todo lo anotado sobre ello, con `field` para una anotación.

## Adónde va lo nuevo

Lo que se anota sobre alguien que ya está en áreas que editas va a todas esas áreas. Una conexión nueva va a las áreas de ambos lados, y quien se crea con ella va a las del otro lado. Lo que creas desde una página, como un evento en una persona o alguien en una foto, va a sus áreas. Todo lo demás va a las áreas marcadas en “Lo nuevo va a”, una o varias. Está en el menú “Añadir” y en Ajustes > Áreas. Sin elegir es la Agenda si editas allí, y si no, tu propia área. Así, quien solo lee anota en su propia área.

Mientras no haya nada anotado sobre algo nuevo, su cuadrado muestra adónde irá lo primero. Allí todavía se puede cambiar.
