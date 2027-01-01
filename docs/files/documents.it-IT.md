---
about: Quali file l’app mostra, legge e in quali cerca.
words: colori, file, documento, PDF, Excel, Word, ZIP, JSON, YAML, XML, HTML, log, codice, tipo di file, formato, caricare, dimensione, estensione
tools: add_file, get_media, list_media, write_text, replace_text, get_mentions
see: views, stacks, markdown, tables, transcripts, mentions
---
# File

La [vista](help:views) “File” mostra tutto ciò che c’è nella libreria, anche foto, video e ricette. Stanno in [pile](help:stacks). Aggiungi file con il più o trascinali nella finestra. Si può conservare ogni tipo di file. Cosa può farne l’app:

| Tipo di file | Vedere | Cercare dentro | Cambiare |
| --- | --- | --- | --- |
| Testo, Markdown | sì | sì | sì |
| JSON, YAML, XML, HTML, log, codice | come testo a colori | sì | no |
| CSV, TSV | come tabella | sì | sì |
| Excel (.xlsx) | primo foglio come tabella | no | no |
| PDF | sì | sì, anche scansionati | no |
| Word (.docx), OpenDocument (.odt) | solo il testo | sì | no |
| Foto, video | sì | testo nell’immagine | ruotare |
| Registrazione | riprodurre | la sua trascrizione | no |
| qualsiasi altro | scaricare e aprire | no | no |

Altro su: [testi](help:markdown), [tabelle](help:tables), [registrazioni](help:recordings).

## Buono a sapersi

- I file grandi si mostrano e si cercano per intero: se ne mostrano fino a 200 MB, si cercano i primi 12 milioni di caratteri
- I file di testo oltre 1 MB si possono solo vedere, non cambiare
- Un file con estensione sconosciuta mostra il suo testo se contiene solo testo
- Le persone il cui nome completo sta in un documento vengono collegate da sole. Le altre sono in “Citati nel testo” da confermare
- Sotto ogni testo ci sono a cosa appartiene, chi l’ha scritto e quando, e in quale [area](help:areas) si trova
- Se un documento ne cita un altro, puoi [collegarli](help:mentions). Quello citato mostra allora “Compare in”
- Più persone possono modificare insieme testi e tabelle CSV. Le versioni precedenti restano
- Un file può essere la [fonte](help:sources) di un’informazione
- Un’IA collegata può aggiungere file fino a 5 MB
