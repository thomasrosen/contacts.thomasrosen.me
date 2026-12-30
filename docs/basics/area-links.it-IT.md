---
about: Cosa succede ai collegamenti quando delle persone entrano in un’area e chi vede la loro categoria.
words: area, aree, collegamento, collegamenti, portare, categoria, nascosta, visibile, è collegato a, condividere
tools: add_to_area, take_out_of_area
see: area-entries, areas, connections, labels
---
# Collegamenti nelle aree

Un [collegamento](help:connections) appartiene a due lati. Con tutto ciò che vi è inserito, sta nelle aree di entrambi i lati.

- Mettere una persona o un’organizzazione in un’area porta con sé tutti i suoi collegamenti. “Porta anche i collegamenti” sta sotto le aree ed è sempre spuntato. Senza la spunta restano dove sono.
- Se l’altro lato non è nell’area, il collegamento vi sporge: si vede che esiste e che cosa vi è inserito, ma non a chi porta. Nel grafo finisce in un cerchio vuoto.
- Quando si toglie qualcuno, il collegamento resta finché l’altro lato è ancora nell’area. Sparisce solo ciò che è inserito sulla persona tolta. Se lì qualcuno inserisce di nuovo qualcosa su di lei, il cerchio vuoto si riempie.

Anche un’IA li porta con `add_to_area`, a meno che non indichi `connections: false`, e viene a sapere quali erano.

## Categorie

Una [categoria](help:labels) tua non va da sola. Se non è nell’area, lì c’è scritto solo “è collegato a”. Ruolo, periodo e note del collegamento si vedono comunque. Le categorie incluse, come “knows” o “is a parent of”, le vedono sempre tutti. In quale area si trova una categoria lo mostra il suo quadrato in Impostazioni > Categorie.
