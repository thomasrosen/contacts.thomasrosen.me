---
about: Jak se čtou CSV, TSV a Excel a co ukazuje vyhodnocení.
words: tabulka, tabulkový soubor, CSV, TSV, Excel, xlsx, sloupec, řádek, statistika, vyhodnocení, graf, stav měřiče, součet
tools: add_file, get_media, replace_text
see: documents, notes
---
# Tabulky

CSV, TSV a Excel (.xlsx, jen první list) se zobrazují jako tabulka. CSV a TSV se dají měnit: klepnout na buňky, přidat řádky nebo změnit všechno najednou v části „Text“.

## Jak je soubor CSV sestaven

```
Datum,Měřič,Poznámka
2026-01-31,14230,
2026-02-28,14391,"Topení, nově nastavené"
```

- První řádek pojmenovává sloupce
- Je-li v buňce oddělovač nebo zalomení, patří do uvozovek
- Data nejjistěji jako `2026-01-31`

## Sloupce

Aplikace odhadne, co sloupec je: text, číslo, datum, trvání, osoba, organizace, ano/ne nebo odkaz. V nabídce sloupce se to dá změnit.

- **Osoba** a **organizace** propojují jména s adresářem
- **Stav měřiče** je číslo, které stále roste. Počítá se pak přírůstek, tedy spotřeba
- **Ignorovat** sloupec z vyhodnocení vynechá

## Vyhodnocení

Součty, průměry, průběh podle let a měsíců, dny v týdnu a co je nejčastější. Kliknutí na sloupec grafu všechno omezí na něj.

Vzorce nejsou a víc tabulek se nedá navzájem propojit.
