---
about: Come un documento diventa una ricetta o istruzioni e come scriverlo per questo.
words: ricetta, ricette vuote, manca, istruzioni, cucinare, cuocere, ingredienti, materiale, passi, porzioni, preparazione, costruire, riparare, fotografato
tools: add_file, change_media, write_text, replace_text, link_text
see: timers, markdown, mentions, labels
---
# Ricette e istruzioni

Una ricetta è un documento come gli altri, con una categoria per questo, di solito “Recipe” o “Instructions”. Decide solo la categoria. Quali lo fanno lo dice il loro “Tipo di categoria” in Impostazioni > [Categorie](help:labels). Anche le tue, come “Dolci”, possono farlo. Sopra il testo passi dalla vista come ricetta al Markdown in cui scrivi.

Tutte le ricette sono nella vista “Ricette”, che scegli in alto nella navigazione. Sopra l’elenco le ordini per alfabeto, per data di aggiunta o per rilevanza: prima ciò che hai aperto e cambiato di più. Ognuna dice di chi è (“Creato da” nei dettagli) e da quando c’è. C’è anche un PDF con quella categoria. Le istruzioni sono in “File”.

Si scrive liberamente, non c’è un modello. Così viene riconosciuto tutto:

```
# Vellutata di zucca

Porzioni: 4
Durata: 1 ora 10 minuti

Da Mira, per le sere fredde.

!@{ID}

## Ingredienti

- 800 g di @{ID|zucca}
- 2 cipolle

## Preparazione

1. **Soffriggere:** Soffriggi le cipolle per 5 minuti.

   !@{ID|Devono diventare così}
2. **Cuocere:** Aggiungi la zucca e cuoci per 25 minuti.

Fonte: @{ID}
```

- Nulla è obbligatorio. Senza `#`, una prima riga breve è il titolo, e “Ingredienti”, “Materiale”, “Preparazione”, “Passaggi” o “Consigli” da soli in una riga sono titoli
- Gli ingredienti funzionano senza trattini se ognuno ha la sua riga e la maggior parte inizia con una quantità
- Le righe `Nome: valore` prima del primo titolo sono informazioni
- `Fonte:` indica un file, come la ricetta fotografata, un indirizzo o parole
- Gli elenchi prima del primo passo sono ingredienti o materiale
- Ogni punto numerato è un passo, il suo nome sta in grassetto all’inizio. Quello che c’è sotto ne fa parte, fino al numero o titolo successivo
- Ogni passo mostra quali ingredienti gli servono. Devono chiamarsi come nell’elenco
- `!@{ID}` mostra un’immagine, un video, una registrazione o un file della galleria. Immagini da internet no
- I tempi come “25 minuti” hanno un [timer](help:timers)

## Ingredienti come cose

Se un ingrediente esiste come cosa, viene collegato da solo: un tocco la apre. Per gli altri c’è il pulsante “Crea come cose” nei dettagli, in “Citati nel testo”. A mano funziona come in ogni testo, con [@](help:mentions).

Non ci sono elenchi da spuntare. Se cambi le porzioni, devi convertire tu le quantità.
