---
about: Collegare nei testi persone e tutto il resto, con @{ID} e @{ID|parole}.
words: menzione, citare, @, collegare, link, ID, nome, riferimento, parentesi graffe, verbale, citati nel testo, automatico
tools: get_mentions, find_mentions, link_text, search
see: markdown, facts, notes
---
# Menzioni

In testi, note e fatti si può collegare ogni persona, organizzazione, luogo, evento, cosa e file. Scrivendo, “@” apre la scelta. Il simbolo della catena collega le parole selezionate.

## Come sta nel testo

- `@{k7Rm2xP}` mostra il nome com’è ora
- `@{k7Rm2xP|suo fratello}` mostra le tue parole “suo fratello”
- `@{k7Rm2xP,m4Tq9wZ|i suoi genitori}` sono parole che indicano più voci
- `!@{k7Rm2xP}` a inizio riga mostra un file proprio lì, per esempio un’immagine intera

## Cosa trova l’app da sola

Riconosce persone, organizzazioni, luoghi, eventi, cose, altri file, telefoni, email, date e orari.

- **Sicuri** sono i nomi completi. Un nome di battesimo da solo di solito è solo un suggerimento da confermare
- **Testi e verbali:** “Collega tutti i sicuri” in “Citati nel testo” mette i collegamenti. Il testo non cambia
- **Le nuove trascrizioni** e i testi di un’IA collegata vengono collegati subito
- **Le [ricette](help:recipes)** si collegano da sole quando le leggi
- **Foto, video e PDF:** il testo che vi si legge viene collegato quando lo guardi, il file resta com’è

## Buono a sapersi

- L’ID sta in fondo a ogni pagina con un pulsante per copiarlo
- `|`, `}`, `,` e `\` ricevono davanti un `\` se fanno parte delle parole o dell’ID
- Davanti alle parole c’è una piccola immagine della persona o dell’organizzazione, per un luogo il suo simbolo rotondo. Una cosa non ne ha
- I luoghi che stanno solo negli indirizzi si scrivono così: `@{adr:locality\|DE\|Köln}`
- Se il file viene aperto altrove, i segni restano e dopo valgono ancora

Se qualcuno cambia nome, il nome cambia ovunque ci sia `@{ID}`. Le tue parole restano.

Ogni pagina dice in quali testi viene citato qualcuno o qualcosa, anche nei file.
