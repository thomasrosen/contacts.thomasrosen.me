---
about: Ve kterých oblastech záznam leží: čtvereček u záznamu, vložení do další oblasti nebo vyjmutí, kam jdou nové záznamy.
words: oblast, oblasti, čtvereček, značka, barva, více oblastí, sdílet, vyjmout, přidat, záznam, dvakrát, nové záznamy jdou do, událost, místo, fakt, vazba, kategorie
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, ai
---
# Záznamy v oblastech

Co jsou [oblasti](help:areas) a kdo v nich co smí, stojí tam. Tady jde o jednotlivý záznam.

U každého záznamu a u jména je malý čtvereček v barvě jeho oblasti. Při více oblastech leží několik přes sebe. Klepnutí na něj otevře výběr: zaškrtnutí vloží záznam i do této oblasti, zrušení zaškrtnutí ho z ní vyjme. Čtvereček u jména platí pro vše, co je k tomu zapsáno. Je i u událostí, míst, faktů, vazeb a kategorií. Ve výběru symbol ukazuje, co v oblasti smíš: číst, upravovat nebo moderovat. Kde jen čteš, je šedá.

- V jedné oblasti záznam zůstává vždy. Kdo ho chce pryč odevšad, smaže ho.
- Kdo vidí více oblastí záznamu, vidí ho jednou a změna platí ve všech. Kdo vidí jen jednu, mění ho jen tam. Ostatní ho pak vidí dvakrát.
- Jediné telefonní číslo v oblasti, kde není jméno, tam ukáže osobu bez jména.
- Kdo je jen v jedné oblasti, čtverečky nevidí.
- Více najednou: vyber osoby (dlouhé stisknutí, Command a kliknutí, nebo v grafu, rodokmenu a organizačním schématu táhni myší obdélník, na mapě se Shiftem). Jejich nabídka má „Přidat do oblasti“ se všemi oblastmi a „Nová oblast“.

AI se ptá pomocí `get_areas_of`, kde něco leží, a mění to pomocí `add_to_area` a `take_out_of_area`: bez `field` pro vše, co je k tomu zapsáno, s `field` pro jeden záznam.

## Kam jdou nové záznamy

Záznam o někom, kdo už je v oblastech, které upravuješ, jde do všech těchto oblastí. Nová vazba jde do oblastí obou stran, a kdo při tom vznikne nově, jde do oblastí druhé strany. Co vytvoříš přímo ze stránky, třeba událost u osoby nebo někoho na fotce, jde do jejích oblastí. Vše ostatní jde do oblastí zaškrtnutých pod „Nové záznamy jdou do“, do jedné nebo několika. Najdeš to v nabídce „Přidat“ a v Nastavení > Oblasti. Bez volby je to Adresář, pokud tam upravuješ, jinak tvá vlastní oblast. Kdo jen čte, zapisuje tedy do vlastní oblasti.

Dokud k něčemu novému není nic zapsáno, ukazuje jeho čtvereček, kam půjdou první záznamy. Tam to jde ještě změnit.
