---
about: In quali aree si trova un inserimento: il quadratino accanto, metterlo in un’altra area o toglierlo, dove vanno le novità.
words: area, aree, quadratino, segno, colore, più aree, condividere, togliere, aggiungere, inserimento, due volte, le novità vanno in, evento, luogo, fatto, collegamento, categoria
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Inserimenti nelle aree

Che cosa sono le [aree](help:areas) e chi può fare cosa al loro interno è spiegato lì. Qui si tratta del singolo inserimento.

Accanto a ogni inserimento e accanto al nome c’è un quadratino del colore della sua area. Con più aree ce ne sono diversi, uno sull’altro. Un tocco apre la scelta: spuntare un’area mette l’inserimento anche lì, togliere la spunta lo toglie da lì. Il quadratino accanto al nome vale per tutto ciò che è inserito al riguardo. C’è anche su eventi, luoghi, fatti, collegamenti e categorie. Nella scelta un simbolo mostra che cosa puoi fare nell’area: leggere, modificare o moderare. Dove leggi soltanto, è grigia.

- Un inserimento resta sempre in un’area. Per toglierlo ovunque, eliminalo.
- Togliendo una persona da un’area si elimina ciò che è inserito solo lì.
- Chi vede più aree di un inserimento lo vede una volta, e una modifica vale in tutte. Chi ne vede una sola lo modifica solo lì. Allora le altre persone lo vedono due volte.
- Un solo numero di telefono in un’area dove il nome non c’è mostra lì la persona senza nome.
- Chi è in una sola area non vede quadratini.
- Più di uno alla volta: seleziona le persone. Il loro menu ha “Aree”, con “Nuova area” alla fine. Una spunta significa che ci sono tutte. Mettere la spunta le inserisce tutte, toglierla le toglie tutte. Se ce ne sono solo alcune, è indicato, e “Togli” vale per quelle. Come si fa con il mouse: [Aree nel grafo](help:area-graph). Cosa succede ai collegamenti: [Collegamenti nelle aree](help:area-links).

Un’IA chiede con `get_areas_of` dove si trova qualcosa e lo cambia con `add_to_area` e `take_out_of_area`: senza `field` per tutto ciò che è inserito al riguardo, con `field` per un inserimento.

## Dove vanno le novità

Ciò che viene inserito su qualcuno che è già in aree che modifichi va in tutte queste aree. Un nuovo collegamento va nelle aree di entrambi i lati, e chi viene creato insieme a esso va in quelle dell’altro lato. Ciò che crei da una pagina, per esempio un evento da una persona o qualcuno su una foto, va nelle sue aree. Tutto il resto va nelle aree spuntate in “Le novità vanno in”, una o più. Si trova nel menu “Aggiungi” e in Impostazioni > Aree. Senza scelta è la Rubrica, se lì modifichi, altrimenti la tua area. Chi legge soltanto inserisce quindi nella propria area.

Finché su qualcosa di nuovo non è inserito nulla, il suo quadratino mostra dove andranno i primi inserimenti. Lì si può ancora cambiare.
