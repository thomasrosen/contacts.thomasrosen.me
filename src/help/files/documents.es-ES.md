---
about: Qué archivos muestra, lee y busca la app.
words: colores, archivo, documento, PDF, Excel, Word, ZIP, JSON, YAML, XML, HTML, registro, código, tipo de archivo, formato, subir, tamaño, extensión
tools: add_file, get_media, list_media, write_text, replace_text, get_mentions
see: stacks, markdown, tables, transcripts, mentions
---
# Archivos

“Todos los archivos” muestra todo lo que hay en la biblioteca, también fotos y vídeos. Están en [pilas](help:stacks). Añade archivos con el signo más o arrástralos a la ventana. Se puede guardar cualquier tipo de archivo. Qué puede hacer la app con cada uno:

| Tipo de archivo | Ver | Buscar dentro | Cambiar |
| --- | --- | --- | --- |
| Texto, Markdown | sí | sí | sí |
| JSON, YAML, XML, HTML, registros, código | como texto con colores | sí | no |
| CSV, TSV | como tabla | sí | sí |
| Excel (.xlsx) | primera hoja como tabla | no | no |
| PDF | sí | sí, también escaneados | no |
| Word (.docx), OpenDocument (.odt) | solo el texto | sí | no |
| Foto, vídeo | sí | texto de la imagen | girar |
| Grabación | reproducir | su transcripción | no |
| cualquier otro | descargar y abrir | no | no |

Más sobre: [textos](help:markdown), [tablas](help:tables), [grabaciones](help:recordings).

## Conviene saber

- JSON, YAML y similares se pueden ver y copiar
- Los archivos grandes se muestran y se buscan enteros: se muestran hasta 200 MB, se buscan los primeros 12 millones de caracteres
- Los archivos de texto de más de 1 MB solo se pueden ver, no cambiar
- Un archivo con extensión desconocida muestra su texto si solo contiene texto
- Las personas cuyo nombre completo está en un documento se vinculan solas con él. Las demás están en “Mencionado en el texto” para confirmar
- Si un documento menciona otro, puedes [vincularlos](help:mentions). En el mencionado pone entonces “Aparece en”
- Varias personas pueden editar a la vez textos y tablas CSV. Las versiones anteriores se conservan
- Un archivo puede ser la [fuente](help:sources) de un dato
- Una IA conectada puede añadir archivos de hasta 5 MB
