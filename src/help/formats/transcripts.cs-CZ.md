---
about: Jak se píše přepis, s časem a tím, kdo mluví.
words: přepis, přepsat, psát, formát, mluvčí, čas, časová značka, titulky, zvuk, zápis, rozhovor
tools: add_transcript, add_file, change_media, name_speaker
see: recordings, markdown, mentions
---
# Přepisy

Přepis je samostatný [dokument](help:markdown), který patří k nahrávce nebo videu. Je to seznam. Před každým záznamem je místo v nahrávce, pak tučně, kdo mluví:

```
- 0:04 **Mira:** To je hezké, že jste tady.
- 0:09 **@{k7Rm2xP|Jonas}:** Děkujeme za pozvání.
- 1:02:15 **Mluvčí 3:** Dá si ještě někdo čaj?
```

- **Čas:** minuty a sekundy, od hodiny `1:02:15`. Klepnutí to místo přehraje
- **Jméno:** tučně s dvojtečkou. Může být [propojené](help:mentions) s osobou
- Čas nebo jméno mohou chybět
- Text mezi tím, který není seznam, zůstává samostatným textem
- Další řádky záznamu jsou odsazené o dvě mezery

Nový řádek začni, když mluví někdo jiný, jinak asi po 30 sekundách.

Koho nový přepis zmiňuje celým jménem, ten je v něm hned [propojený](help:mentions). Ve starších pomůže „Propojit všechny jisté“.

## Čtení slovo za slovem

Napsal-li přepis model na [vlastním serveru](help:servers), při přehrávání se rozsvítí slovo, které právě zaznívá. Funguje to i po opravě slov. V ručně psaných přepisech je označený jen záznam.

## Neznámí mluvčí

„Mluvčí 1“ a „Mluvčí 2“ jsou hlasy beze jména. Nad přepisem se aplikace zeptá, kdo to je, a jméno pak změní všude.

## Starší formát

Dříve to byly odstavce jako `[1:12 Mira] Text`. Stále platí a není třeba je měnit.
