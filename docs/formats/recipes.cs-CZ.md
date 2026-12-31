---
about: Jak se z dokumentu stane recept nebo návod a jak ho k tomu napsat.
words: recept, recepty prázdné, chybí, návod, vařit, péct, ingredience, suroviny, materiál, kroky, porce, postup, stavět, opravit, vyfocený
tools: add_file, change_media, write_text, replace_text, link_text
see: recipe-view, timers, markdown, mentions, labels
---
# Recepty a návody

Recept je dokument jako každý jiný, jen s kategorií, obvykle „Recipe“ nebo „Instructions“. Rozhoduje jen kategorie. Které to jsou, říká jejich „Druh kategorie“ v Nastavení > [Kategorie](help:labels). Můžou to být i vlastní, například „Pečení“.

Jak recept vypadá, jak se v něm pohybuješ a jak v něm hledáš, je v části [Prohlížení receptů](help:recipe-view).

Píše se volně, šablona není. Nejlépe to vypadá takto:

```
!@{ID}

# Dýňová polévka

Na chladné večery, od Miry.

Porce: 4
Doba: 1 hodina 10 minut

## Ingredience

- 800 g @{ID|dýně}
- 2 cibule

## Postup

### Osmahnout

Cibuli smaž 5 minut.

!@{ID|Takhle má vypadat}

### Uvařit

Přidej dýni a vař 25 minut.

| Hrnec | Doba |
| --- | --- |
| Tlakový hrnec | 8 minut |

## Tipy

Ohřátá chutná ještě líp.

Zdroj: @{ID}
```

- `#` je název, `##` kapitola, `###` krok. Kroky počítá aplikace sama, i přes více kapitol, číslo tedy do nadpisu nepatří
- Obrázek nad názvem nebo hned pod ním je titulní. Text pod názvem je popis, stojí na titulním obrázku i na dlaždici
- Řádky `Název: hodnota` před první kapitolou jsou údaje. Doba a porce stojí na titulním obrázku
- Ingredience jsou seznam s množstvím vpředu. `###` mezi nimi, například „Na těsto“, je skupina, ne krok
- Vše pod `###` patří ke kroku: text, seznamy, tabulky, obrázky
- `!@{ID}` ukáže obrázek, video, nahrávku nebo soubor z galerie. Obrázky z internetu ne
- Každý krok ukazuje, které ingredience potřebuje. Musí se tam jmenovat stejně jako v seznamu
- Časy jako „25 minut“ mají [časovač](help:timers), i v tabulkách
- `Zdroj:` uvádí soubor, například vyfocený recept, adresu nebo slova

Nic z toho není povinné. Kroky jsou i číslované seznamy (`1. **Osmahnout:** …`), bez `#` je krátký první řádek název a „Ingredience“ nebo „Postup“ samotné na řádku jsou nadpisy.

## Ingredience jako věci

Existuje-li ingredience jako věc, propojí se sama: klepnutím se otevře. Pro ostatní je v podrobnostech v části „Zmíněno v textu“ tlačítko „Vytvořit jako věci“. Ručně to jde jako v každém textu přes [@](help:mentions).

Zaškrtávací seznamy nejsou. Změníš-li počet porcí, množství si musíš přepočítat.
