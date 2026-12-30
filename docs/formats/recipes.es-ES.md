---
about: Cómo un documento se convierte en receta o instrucciones y cómo escribirlo para ello.
words: receta, recetas vacías, falta, instrucciones, cocinar, hornear, ingredientes, material, pasos, raciones, preparación, construir, reparar, fotografiado
tools: add_file, change_media, write_text, replace_text, link_text
see: timers, markdown, mentions, labels
---
# Recetas e instrucciones

Una receta es un documento como cualquier otro, con una categoría para ello, normalmente “Recipe” o “Instructions”. Solo decide la categoría. Cuáles lo hacen lo dice su “Tipo de categoría” en Ajustes > [Categorías](help:labels). Las tuyas, como “Repostería”, también pueden. Encima del texto cambias entre la vista como receta y el Markdown en el que escribes.

Todas las recetas están en la vista “Recetas”, que eliges arriba en la navegación. Encima de la lista las ordenas por alfabeto, por fecha de adición o por relevancia: primero lo que más abriste y cambiaste. En cada una pone quién la hizo (“Creado por” en los detalles) y desde cuándo está. Un PDF con esa categoría también está ahí. Las instrucciones están en “Archivos”.

Se escribe libremente, no hay plantilla. Así se reconoce todo:

```
# Crema de calabaza

Raciones: 4
Duración: 1 hora 10 minutos

De Mira, para noches frías.

!@{ID}

## Ingredientes

- 800 g de @{ID|calabaza}
- 2 cebollas

## Preparación

1. **Sofreír:** Sofríe las cebollas 5 minutos.

   !@{ID|Así deben quedar}
2. **Cocer:** Añade la calabaza y cuece 25 minutos.

Fuente: @{ID}
```

- Nada es obligatorio. Sin `#`, una primera línea corta es el título, e “Ingredientes”, “Material”, “Preparación”, “Pasos” o “Consejos” solos en una línea son títulos
- Los ingredientes valen sin guiones si cada uno tiene su línea y la mayoría empieza con una cantidad
- Las líneas `Nombre: valor` antes del primer título son datos
- `Fuente:` nombra un archivo, como la receta fotografiada, una dirección o palabras
- Las listas antes del primer paso son ingredientes o material
- Cada punto numerado es un paso, su nombre va en negrita al principio. Lo de debajo forma parte de él, hasta el siguiente número o título
- Cada paso muestra qué ingredientes necesita. Para eso deben llamarse igual que en la lista
- `!@{ID}` muestra una imagen, un vídeo, una grabación o un archivo de la galería. Imágenes de internet no
- Tiempos como “25 minutos” tienen [temporizador](help:timers)

## Ingredientes como cosas

Si un ingrediente existe como cosa, se vincula solo: un toque la abre. Para los demás está el botón “Crear como cosas” en los detalles, en “Mencionado en el texto”. A mano funciona como en cualquier texto, con [@](help:mentions).

No hay listas para marcar. Si cambias las raciones, tienes que convertir las cantidades.
