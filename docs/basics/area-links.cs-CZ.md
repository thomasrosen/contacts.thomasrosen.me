---
about: Co se stane s vazbami, když osoby přijdou do oblasti, a kdo vidí jejich kategorii.
words: oblast, oblasti, vazba, vazby, vzít s sebou, kategorie, skrytá, viditelná, má vazbu na, sdílet
tools: add_to_area, take_out_of_area
see: area-entries, areas, connections, labels
---
# Vazby v oblastech

[Vazba](help:connections) patří dvěma stranám. Se vším, co je u ní zapsáno, leží v oblastech obou stran.

- Kdo vloží osobu nebo organizaci do oblasti, vezme s sebou všechny její vazby. „Vzít s sebou vazby“ stojí pod oblastmi a je vždy zaškrtnuté. Bez zaškrtnutí zůstanou, kde jsou.
- Když druhá strana v oblasti není, vazba do ní zasahuje: je vidět, že existuje a co je u ní zapsáno, ale ne, ke komu vede. V grafu končí u prázdného kruhu.
- Když někoho vyjmeš, vazba zůstane, dokud je druhá strana ještě v oblasti. Zmizí jen to, co je tam zapsáno o vyjmuté osobě. Když tam k ní někdo zase něco zapíše, prázdný kruh se zaplní.

AI je pomocí `add_to_area` vezme také, pokud neuvede `connections: false`, a dozví se, které to byly.

## Kategorie

Vlastní [kategorie](help:labels) sama nejde. Když v oblasti není, stojí tam jen „má vazbu na“. Role, období a poznámky vazby jsou přesto vidět. Dodané kategorie, například „knows“ nebo „is a parent of“, vidí vždy všichni. Ve které oblasti kategorie leží, ukazuje její čtvereček v Nastavení > Kategorie.
