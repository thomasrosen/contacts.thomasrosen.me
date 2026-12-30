---
about: Které soubory aplikace ukazuje, čte a prohledává.
words: barvy, soubor, dokument, PDF, Excel, Word, ZIP, JSON, YAML, XML, HTML, log, kód, typ souboru, formát, nahrát, velikost, přípona
tools: add_file, get_media, list_media, write_text, replace_text, get_mentions
see: stacks, markdown, tables, transcripts, mentions
---
# Soubory

„Všechny soubory“ ukazují vše v knihovně, i fotky a videa. Leží ve [skupinách](help:stacks). Soubory přidáš tlačítkem plus nebo přetažením do okna. Uchovat se dá každý typ souboru. Co s ním aplikace umí:

| Typ souboru | Prohlížet | Hledat uvnitř | Měnit |
| --- | --- | --- | --- |
| Text, Markdown | ano | ano | ano |
| JSON, YAML, XML, HTML, logy, kód | jako text s barvami | ano | ne |
| CSV, TSV | jako tabulku | ano | ano |
| Excel (.xlsx) | první list jako tabulku | ne | ne |
| PDF | ano | ano, i naskenované | ne |
| Word (.docx), OpenDocument (.odt) | jen text | ano | ne |
| Fotka, video | ano | text v obrázku | otočit |
| Nahrávka | přehrát | její přepis | ne |
| cokoli jiného | stáhnout a otevřít | ne | ne |

Více k tématu: [texty](help:markdown), [tabulky](help:tables), [nahrávky](help:recordings).

## Dobré vědět

- JSON, YAML a podobné se dají prohlížet a kopírovat
- Velké soubory se ukazují a prohledávají celé: zobrazí se až 200 MB, prohledá se prvních 12 milionů znaků
- Textové soubory nad 1 MB se dají jen prohlížet, ne měnit
- Soubor s neznámou příponou ukáže svůj text, je-li v něm jen text
- Osoby, jejichž celé jméno je v dokumentu, se s ním propojí samy. Ostatní jsou v „Zmíněno v textu“ k potvrzení
- Zmiňuje-li dokument jiný, můžeš je [propojit](help:mentions). U zmíněného pak stojí „Vyskytuje se v“
- Texty a tabulky CSV může upravovat víc lidí současně. Starší verze zůstávají
- Soubor může být [zdrojem](help:sources) údaje
- Propojená AI může přidávat soubory do 5 MB
