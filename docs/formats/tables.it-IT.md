---
about: Come vengono letti CSV, TSV ed Excel e cosa mostra l’analisi.
words: tabella, foglio di calcolo, CSV, TSV, Excel, xlsx, colonna, riga, statistica, analisi, grafico, lettura del contatore, totale
tools: add_file, get_media, replace_text
see: documents, notes
---
# Tabelle

CSV, TSV ed Excel (.xlsx, solo il primo foglio) si vedono come tabella. CSV e TSV si possono cambiare: toccare celle, aggiungere righe o cambiare tutto insieme in “Testo”.

## Com’è fatto un file CSV

```
Data,Contatore,Nota
2026-01-31,14230,
2026-02-28,14391,"Riscaldamento, regolato di nuovo"
```

- La prima riga dà il nome alle colonne
- Se in una cella c’è un separatore o un a capo, va tra virgolette
- Le date, più sicuro come `2026-01-31`

## Colonne

L’app indovina cos’è una colonna: testo, numero, data, durata, persona, organizzazione, sì/no o link. Si può cambiare nel menu della colonna.

- **Persona** e **organizzazione** collegano i nomi con la rubrica
- **Lettura del contatore** è un numero che sale sempre. Conta allora l’aumento, cioè il consumo
- **Ignora** lascia una colonna fuori dall’analisi

## Analisi

Totali, medie, l’andamento per anno e mese, i giorni della settimana e ciò che è più frequente. Un clic su una barra restringe tutto a quella.

Non ci sono formule, e più tabelle non si possono collegare tra loro.
