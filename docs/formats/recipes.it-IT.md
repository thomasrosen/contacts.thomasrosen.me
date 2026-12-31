---
about: Come un documento diventa una ricetta o istruzioni e come scriverlo per questo.
words: ricetta, ricette vuote, manca, istruzioni, cucinare, cuocere, ingredienti, materiale, passi, porzioni, preparazione, costruire, riparare, fotografato
tools: add_file, change_media, write_text, replace_text, link_text
see: recipe-view, timers, markdown, mentions, labels
---
# Ricette e istruzioni

Una ricetta è un documento come gli altri, con una categoria per questo, di solito “Recipe” o “Instructions”. Decide solo la categoria. Quali lo fanno lo dice il loro “Tipo di categoria” in Impostazioni > [Categorie](help:labels). Anche le tue, come “Dolci”, possono farlo.

Che aspetto ha una ricetta, come ti ci muovi e come ci cerchi dentro è spiegato in [Guardare le ricette](help:recipe-view).

Si scrive liberamente, non c’è un modello. Il risultato più bello viene così:

```
!@{ID}

# Vellutata di zucca

Per le sere fredde, da Mira.

Porzioni: 4
Durata: 1 ora 10 minuti

## Ingredienti

- 800 g di @{ID|zucca}
- 2 cipolle

## Preparazione

### Soffriggere

Soffriggi le cipolle per 5 minuti.

!@{ID|Devono diventare così}

### Cuocere

Aggiungi la zucca e cuoci per 25 minuti.

| Pentola | Tempo |
| --- | --- |
| Pentola a pressione | 8 minuti |

## Consigli

Riscaldata è ancora più buona.

Fonte: @{ID}
```

- `#` è il titolo, `##` un capitolo, `###` un passo. I passi li conta l’app, anche su più capitoli, quindi il numero non va nel titolo del passo
- L’immagine sopra il titolo o subito sotto è la copertina. Il testo sotto il titolo è la descrizione, sta sulla copertina e sul riquadro
- Le righe `Nome: valore` prima del primo capitolo sono informazioni. Durata e porzioni stanno sulla copertina
- Gli ingredienti sono un elenco con la quantità davanti. Un `###` tra loro, come “Per l’impasto”, è un gruppo e non un passo
- Tutto ciò che sta sotto un `###` fa parte del passo: testo, elenchi, tabelle, immagini
- `!@{ID}` mostra un’immagine, un video, una registrazione o un file della galleria. Immagini da internet no
- Ogni passo mostra quali ingredienti gli servono. Devono chiamarsi come nell’elenco
- I tempi come “25 minuti” hanno un [timer](help:timers), anche nelle tabelle
- `Fonte:` indica un file, come la ricetta fotografata, un indirizzo o parole

Nulla è obbligatorio. Anche gli elenchi numerati sono passi (`1. **Soffriggere:** …`), senza `#` una prima riga breve è il titolo, e “Ingredienti” o “Preparazione” da soli in una riga sono titoli.

## Ingredienti come cose

Se un ingrediente esiste come cosa, viene collegato da solo: un tocco la apre. Per gli altri c’è il pulsante “Crea come cose” nei dettagli, in “Citati nel testo”. A mano funziona come in ogni testo, con [@](help:mentions).

Non ci sono elenchi da spuntare. Se cambi le porzioni, devi convertire tu le quantità.
