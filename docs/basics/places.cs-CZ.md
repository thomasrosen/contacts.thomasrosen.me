---
about: Co je místo, jak místa vznikají z adres, jejich kategorie, poloha a co ukazuje mapa.
words: mapa, místo, adresa, poloha, ulice, město, obec, PSČ, kraj, země, stát, kategorie, sightseeing, okolí, souřadnice, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: types, life-story, labels, tidy-up, map-sheets, map-move
---
# Místa a mapa

Místo je dům, ulice, PSČ, město, spolková země nebo stát. Nebo bod s vlastním názvem, například vyhlídka. Kavárna na něm je organizace s touto adresou.

## Z adres

Každá část adresy je samostatné místo. „Hauptstraße 5a, 50667 Köln, Německo“ leží v:

- Hauptstraße 5a
- Hauptstraße
- 50667 Köln
- Köln
- Německo

Stránka místa ukazuje, v čem leží, co leží v něm a všechny, kdo tam jsou nebo byli. Místo existuje, dokud v něm leží nějaká adresa. Nepřidáváš ho ani nemažeš.

Změna adresy místo nepřejmenuje: adresa pak leží v jiném. Velikost písmen, mezery a „St.“ místo „Straße“ nevadí, vše ostatní ano. Když si aplikace všimne dvou podob, například „Koeln“ a „Köln“, zeptá se v [oznámeních](help:tidy-up), která zůstane. Adresy té druhé se přepíšou.

## Kategorie, poloha, poznámky

Každé místo může mít [kategorie](help:labels), například „Sightseeing“, a k tomu polohu a poznámky. Zůstávají u místa, i když v něm už žádná adresa neleží. Oznámení pak nabídnou jeho smazání.

I adresa má polohu: „Upravit“, pak „Přidat pole“ > „Poloha“. U adresy s číslem domu platí pro všechny v tom domě.

## Na mapě

- Osoby a místa jsou kulaté, organizace hranaté, fotky leží tam, kde vznikly
- Místa a organizace mají barvu a symbol své kategorie, nebo svůj obrázek. U míst je to propojená fotka bez osob
- Název stojí vpravo vedle, dokud je tam místo
- Klepnutí z ní udělá velký špendlík, jehož hrot ukazuje přesné místo
- Co se překrývá, stane se skupinou. Klepnutí přiblíží
- Pravé kliknutí nebo dlouhý stisk > „Zobrazit vše“ ukáže vše v okolí, i jako filtr
- Ve vyhledávacím poli vybereš, co chceš vidět

Bledá čárkovaná místa jsou tam jen přibližně. „Přesunout“ určí přesný bod.

## Přidávání míst

Sdílený odkaz z Google Maps nebo Apple Map vložíš do kteréhokoli pole adresy. Seznamy uložené v Google Maps přijdou přes [import](help:import-export).

Obrysy a adresy jsou z OpenStreetMap. Často prohlížené mapy zůstávají v zařízení pro dobu bez internetu.

## Pro AI

`get` místa vrátí `level` (část adresy), `liesIn` a `inside`. Záznamy bez `id` ještě nejsou uložené: vytvoří je `create_place` s `level` a `address`, například pro kategorii. Kategorie patří do `labels`, poloha adresy do `geo` pole.
