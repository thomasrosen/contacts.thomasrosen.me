---
about: How CSV, TSV and Excel are read and what the analysis shows.
words: table, spreadsheet, CSV, TSV, Excel, xlsx, column, row, statistics, analysis, chart, meter reading, total
tools: add_file, get_media, replace_text
see: documents, notes
---
# Tables

CSV, TSV and Excel (.xlsx, only the first sheet) are shown as a table. CSV and TSV can be changed: tap cells, add rows or change everything at once under “Text”.

## How a CSV file is built

```
Date,Meter,Note
2026-01-31,14230,
2026-02-28,14391,"Heating, newly adjusted"
```

- The first row names the columns
- If a cell has a separator or a new line in it, it goes in quotation marks
- Dates are safest as `2026-01-31`

## Columns

The app guesses what a column is: text, number, date, duration, person, organisation, yes/no or link. It can be changed in the menu of the column.

- **Person** and **organisation** link names with the address book
- **Meter reading** is a number that always rises. What counts then is the increase, so the consumption
- **Ignore** leaves a column out of the analysis

## Analysis

Totals, averages, the course by year and month, weekdays and what is most frequent. Clicking a bar narrows everything down to it.

There are no formulas, and several tables can’t be linked with each other.
