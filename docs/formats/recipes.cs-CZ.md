---
about: Jak se z dokumentu stane recept nebo návod a jak ho k tomu napsat.
words: recept, recepty prázdné, chybí, návod, vařit, péct, ingredience, suroviny, materiál, kroky, porce, postup, stavět, opravit, vyfocený
tools: add_file, change_media, write_text, replace_text, link_text
see: timers, markdown, mentions, labels
---
# Recepty a návody

Recept je dokument jako každý jiný, jen s kategorií, obvykle „Recipe“ nebo „Instructions“. Rozhoduje jen kategorie. Které to jsou, říká jejich „Druh kategorie“ v Nastavení > [Kategorie](help:labels). Můžou to být i vlastní, například „Pečení“. Nad textem přepínáš mezi zobrazením receptu a Markdownem, ve kterém píšeš.

Všechny recepty jsou v zobrazení „Recepty“, které vybereš nahoře v navigaci. Nad seznamem je seřadíš podle abecedy, podle data přidání nebo podle důležitosti: nejdřív, co nejčastěji otevíráš a měníš. U každého stojí, od koho je („Vytvořil/a“ v podrobnostech) a odkdy tu je. Je tam i PDF s takovou kategorií. Návody jsou v „Souborech“.

Píše se volně, šablona není. Takto se pozná všechno:

```
# Dýňová polévka

Porce: 4
Doba: 1 hodina 10 minut

Od Miry, na chladné večery.

!@{ID}

## Ingredience

- 800 g @{ID|dýně}
- 2 cibule

## Postup

1. **Osmahnout:** Cibuli smaž 5 minut.

   !@{ID|Takhle má vypadat}
2. **Uvařit:** Přidej dýni a vař 25 minut.

Zdroj: @{ID}
```

- Nic z toho není povinné. Bez `#` je krátký první řádek název a „Ingredience“, „Materiál“, „Postup“, „Kroky“ nebo „Tipy“ samotné na řádku jsou nadpisy
- Ingredience fungují i bez odrážek, má-li každá svůj řádek a většina začíná množstvím
- Řádky `Název: hodnota` před prvním nadpisem jsou údaje
- `Zdroj:` uvádí soubor, například vyfocený recept, adresu nebo slova
- Seznamy před prvním krokem jsou ingredience nebo materiál
- Každý číslovaný bod je krok, jeho název je tučně na začátku. Vše pod ním k němu patří až do dalšího čísla nebo nadpisu
- Každý krok ukazuje, které ingredience potřebuje. Musí se tam jmenovat stejně jako v seznamu
- `!@{ID}` ukáže obrázek, video, nahrávku nebo soubor z galerie. Obrázky z internetu ne
- Časy jako „25 minut“ mají [časovač](help:timers)

## Ingredience jako věci

Existuje-li ingredience jako věc, propojí se sama: klepnutím se otevře. Pro ostatní je v podrobnostech v části „Zmíněno v textu“ tlačítko „Vytvořit jako věci“. Ručně to jde jako v každém textu přes [@](help:mentions).

Zaškrtávací seznamy nejsou. Změníš-li počet porcí, množství si musíš přepočítat.
