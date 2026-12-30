---
about: Cómo se leen CSV, TSV y Excel y qué muestra el análisis.
words: tabla, hoja de cálculo, CSV, TSV, Excel, xlsx, columna, fila, estadística, análisis, gráfico, lectura del contador, total
tools: add_file, get_media, replace_text
see: documents, notes
---
# Tablas

CSV, TSV y Excel (.xlsx, solo la primera hoja) se muestran como tabla. CSV y TSV se pueden cambiar: tocar celdas, añadir filas o cambiarlo todo a la vez en “Texto”.

## Cómo se construye un archivo CSV

```
Fecha,Contador,Nota
2026-01-31,14230,
2026-02-28,14391,"Calefacción, recién ajustada"
```

- La primera fila da nombre a las columnas
- Si en una celda hay un separador o un salto de línea, va entre comillas
- Las fechas, lo más seguro como `2026-01-31`

## Columnas

La app adivina qué es una columna: texto, número, fecha, duración, persona, organización, sí/no o enlace. Se puede cambiar en el menú de la columna.

- **Persona** y **organización** vinculan los nombres con la agenda
- **Lectura del contador** es un número que siempre sube. Entonces cuenta el aumento, es decir, el consumo
- **Ignorar** deja una columna fuera del análisis

## Análisis

Totales, medias, la evolución por año y mes, días de la semana y lo más frecuente. Un clic en una barra lo limita todo a ella.

No hay fórmulas, y no se pueden vincular varias tablas entre sí.
