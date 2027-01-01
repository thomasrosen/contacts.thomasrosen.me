---
about: Vincular en textos personas y todo lo demás, con @{ID} y @{ID|palabras}.
words: mención, mencionar, @, vincular, ID, nombre, referencia, llaves, acta, mencionado en el texto, automático
tools: get_mentions, find_mentions, link_text, search
see: markdown, facts, notes
---
# Menciones

En textos, notas y hechos se puede vincular cualquier persona, organización, lugar, evento, cosa y archivo. Al escribir, “@” abre la selección. El símbolo de la cadena vincula las palabras seleccionadas.

## Cómo está en el texto

- `@{k7Rm2xP}` muestra el nombre tal como es ahora
- `@{k7Rm2xP|su hermano}` muestra tus propias palabras “su hermano”
- `@{k7Rm2xP,m4Tq9wZ|sus padres}` son palabras que se refieren a varios
- `!@{k7Rm2xP}` al principio de una línea muestra ahí mismo un archivo, por ejemplo una imagen entera

## Qué encuentra la app sola

Reconoce personas, organizaciones, lugares, eventos, cosas, otros archivos, teléfonos, correos, fechas y horas.

- **Seguros** son los nombres completos. Un nombre de pila solo suele ser una sugerencia para confirmar
- **Textos y actas:** “Vincular todos los seguros” en “Mencionado en el texto” pone los vínculos. El texto no cambia
- **Las transcripciones nuevas** y los textos de una IA conectada se vinculan al momento
- **Las [recetas](help:recipes)** se vinculan solas al leerlas
- **Fotos, vídeos y PDF:** el texto que se lee en ellos se vincula al mirarlo, el archivo queda como está

## Conviene saber

- El ID está abajo del todo en cada página, con un botón para copiarlo
- `|`, `}`, `,` y `\` llevan delante un `\` si forman parte de las palabras o del ID
- Delante de las palabras hay una imagen pequeña de la persona u organización, en un lugar su símbolo redondo. Una cosa no tiene ninguno
- Los lugares que solo están en direcciones se escriben así: `@{adr:locality\|DE\|Köln}`
- Si el archivo se abre en otro sitio, los signos se quedan y después siguen valiendo

Si alguien cambia de nombre, este cambia en todos los sitios donde pone `@{ID}`. Tus propias palabras se quedan.

En cada página pone en qué textos se menciona a alguien o algo, también en archivos.
