---
about: Cómo un documento se convierte en receta o instrucciones y cómo escribirlo para ello.
words: receta, recetas vacías, falta, instrucciones, cocinar, hornear, ingredientes, material, pasos, raciones, preparación, construir, reparar, fotografiado
tools: add_file, change_media, write_text, replace_text, link_text
see: recipe-view, timers, markdown, mentions, labels
---
# Recetas e instrucciones

Una receta es un documento como cualquier otro, con una categoría para ello, normalmente “Recipe” o “Instructions”. Solo decide la categoría. Cuáles lo hacen lo dice su “Tipo de categoría” en Ajustes > [Categorías](help:labels). Las tuyas, como “Repostería”, también pueden.

Cómo se ve una receta, cómo te mueves por ella y cómo buscas en ella está en [Ver recetas](help:recipe-view).

Se escribe libremente, no hay plantilla. Así queda mejor:

```
!@{ID}

# Crema de calabaza

Para noches frías, de Mira.

Raciones: 4
Duración: 1 hora 10 minutos

## Ingredientes

- 800 g de @{ID|calabaza}
- 2 cebollas

## Preparación

### Sofreír

Sofríe las cebollas 5 minutos.

!@{ID|Así deben quedar}

### Cocer

Añade la calabaza y cuece 25 minutos.

| Olla | Tiempo |
| --- | --- |
| Olla a presión | 8 minutos |

## Consejos

Recalentada sabe aún mejor.

Fuente: @{ID}
```

- `#` es el título, `##` un capítulo, `###` un paso. La app cuenta los pasos sola, también entre varios capítulos, así que el número no va en el título del paso
- La imagen encima del título o justo debajo es la portada. El texto debajo del título es la descripción, está en la portada y en el mosaico
- Las líneas `Nombre: valor` antes del primer capítulo son datos. La duración y las raciones están en la portada
- Los ingredientes son una lista con la cantidad delante. Un `###` entre ellos, como “Para la masa”, es un grupo y no un paso
- Todo lo que hay debajo de un `###` es del paso: texto, listas, tablas, imágenes
- `!@{ID}` muestra una imagen, un vídeo, una grabación o un archivo de la galería. Imágenes de internet no
- Cada paso muestra qué ingredientes necesita. Para eso deben llamarse igual que en la lista
- Tiempos como “25 minutos” tienen [temporizador](help:timers), también en tablas
- `Fuente:` nombra un archivo, como la receta fotografiada, una dirección o palabras

Nada es obligatorio. Las listas numeradas también son pasos (`1. **Sofreír:** …`), sin `#` una primera línea corta es el título, e “Ingredientes” o “Preparación” solos en una línea son títulos.

## Ingredientes como cosas

Si un ingrediente existe como cosa, se vincula solo: un toque la abre. Para los demás está el botón “Crear como cosas” en los detalles, en “Mencionado en el texto”. A mano funciona como en cualquier texto, con [@](help:mentions).

No hay listas para marcar. Si cambias las raciones, tienes que convertir las cantidades.
