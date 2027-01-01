---
about: Propojení osob a všeho ostatního v textech, pomocí @{ID} a @{ID|slova}.
words: zmínka, zmínit, @, propojit, odkaz, ID, jméno, závorky, zápis, zmíněno v textu, automaticky
tools: get_mentions, find_mentions, link_text, search
see: markdown, facts, notes
---
# Zmínky

V textech, poznámkách a faktech se dá propojit každá osoba, organizace, místo, událost, věc a soubor. Při psaní otevře „@“ výběr. Symbol řetězu propojí označená slova.

## Jak to stojí v textu

- `@{k7Rm2xP}` ukazuje jméno, jaké je teď
- `@{k7Rm2xP|její bratr}` ukazuje vlastní slova „její bratr“
- `@{k7Rm2xP,m4Tq9wZ|její rodiče}` jsou slova, která znamenají víc položek
- `!@{k7Rm2xP}` na začátku řádku ukáže soubor přímo tam, například obrázek v plné velikosti

## Co aplikace najde sama

Pozná osoby, organizace, místa, události, věci, jiné soubory, telefony, e-maily, data a časy.

- **Jistá** jsou celá jména. Samotné křestní jméno je většinou jen návrh k potvrzení
- **Texty a zápisy:** „Propojit všechny jisté“ v části „Zmíněno v textu“ vloží propojení. Znění zůstává
- **Nové přepisy** a texty od propojené AI se propojí hned
- **[Recepty](help:recipes)** se propojí samy, když je čteš
- **Fotky, videa a PDF:** text z nich přečtený se propojí při prohlížení, soubor zůstává, jaký je

## Dobré vědět

- ID je úplně dole na každé stránce s tlačítkem ke zkopírování
- `|`, `}`, `,` a `\` dostanou před sebe `\`, patří-li ke slovům nebo k ID
- Před slovy je malý obrázek osoby nebo organizace, u místa jeho kulatý symbol. Věc žádný nemá
- Místa, která jsou jen v adresách, se v textu píšou takto: `@{adr:locality\|DE\|Köln}`
- Otevře-li se soubor jinde, znaky v něm zůstanou a platí i potom

Když se někdo přejmenuje, změní se jméno všude, kde je `@{ID}`. Vlastní slova zůstávají.

Každá stránka říká, ve kterých textech je někdo nebo něco zmíněno, i v souborech.
