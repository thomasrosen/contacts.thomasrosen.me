---
about: En qué áreas está una anotación: el cuadrado junto a ella, ponerla en otra área o sacarla, adónde va lo nuevo.
words: área, áreas, cuadrado, signo, color, varias áreas, compartir, sacar, añadir, anotación, dos veces, lo nuevo va a, evento, lugar, hecho, conexión, categoría
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Anotaciones en áreas

Todo está en [áreas](help:areas). Aquí se trata de una sola anotación.

Junto a cada anotación y junto al nombre hay un cuadrado pequeño del color de su área. Con varias áreas hay varios, uno sobre otro. Al tocarlo se abre la selección: marcar un área pone la anotación también allí, desmarcarla la saca de allí. El cuadrado junto al nombre vale para todo lo anotado sobre ello. También está en eventos, lugares, hechos, conexiones y categorías. En las listas solo informa. En la selección un símbolo muestra qué puedes hacer en el área: leer, editar o moderar. Donde solo lees, aparece en gris.

- Una anotación está siempre en al menos un área. Para moverla, marca primero la nueva y desmarca después la antigua. Solo desaparece del todo si la eliminas.
- Lo anotado sobre alguien solo en el área de la que lo sacas se queda allí. En lugar de la marca hay entonces una raya.
- Quien ve varias áreas de una anotación la ve una vez, y un cambio vale en todas. Quien ve solo una la cambia solo allí. Entonces las demás personas la ven dos veces.
- Un solo número de teléfono en un área donde no está el nombre muestra allí a la persona sin nombre.
- Quien está en una sola área no ve cuadrados.
- Varias a la vez: selecciona personas y abre “Áreas” en el menú. Marca: están todas, raya: solo algunas o solo una parte. Un clic las pone a todas o las saca a todas.
- Un clic vale tras un segundo o al cerrarse el menú. Hasta entonces, otro clic lo deshace.
- Un área en la que no ves nada no está en la lista, salvo si formas parte de ella.

Una IA pregunta con `get_areas_of` dónde está algo y lo cambia con `add_to_area` y `take_out_of_area`: sin `field` para todo lo anotado sobre ello, con `field` para una anotación.

## Adónde va lo nuevo

Lo que se anota sobre alguien que ya está en áreas que editas va a todas esas áreas. Una conexión nueva va a las áreas de ambos lados, y quien se crea con ella va a las del otro lado. Lo que creas desde una página, como un evento en una persona, va a sus áreas. Todo lo demás va a las áreas marcadas en “Lo nuevo va a”, una o varias. Está en el menú “Añadir” y en Ajustes > Áreas. Sin elegir es la Agenda si editas allí, y si no, tu propia área.

Mientras no haya nada anotado sobre algo nuevo, su cuadrado muestra adónde irá lo primero. Allí todavía se puede cambiar.
