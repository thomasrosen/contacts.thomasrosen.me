---
about: Ve kterých oblastech záznam leží: čtvereček u záznamu, vložení do další oblasti nebo vyjmutí, kam jdou nové záznamy.
words: oblast, oblasti, čtvereček, značka, barva, více oblastí, sdílet, vyjmout, přidat, záznam, dvakrát, nové záznamy jdou do, událost, místo, fakt, vazba, kategorie
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Záznamy v oblastech

Všechno leží v [oblastech](help:areas). Tady jde o jednotlivý záznam.

U každého záznamu a u jména je malý čtvereček v barvě jeho oblasti. Při více oblastech leží několik přes sebe. Klepnutí na něj otevře výběr: zaškrtnutí vloží záznam i do této oblasti, zrušení zaškrtnutí ho z ní vyjme. Čtvereček u jména platí pro vše, co je k tomu zapsáno. Je i u událostí, míst, faktů, vazeb a kategorií. V seznamech jen informuje. Ve výběru symbol ukazuje, co v oblasti smíš: číst, upravovat nebo moderovat. Kde jen čteš, je šedá.

- Záznam leží vždy aspoň v jedné oblasti. Pro přesun nejdřív zaškrtni novou a pak zruš starou. Úplně pryč je, až když ho smažeš.
- Co je k osobě zapsané jen v oblasti, ze které ji vyjmeš, tam zůstane. Místo zaškrtnutí je tam pak čárka.
- Kdo vidí více oblastí záznamu, vidí ho jednou a změna platí ve všech. Kdo vidí jen jednu, mění ho jen tam. Ostatní ho pak vidí dvakrát.
- Jediné telefonní číslo v oblasti, kde není jméno, tam ukáže osobu bez jména.
- Kdo je jen v jedné oblasti, čtverečky nevidí.
- Více najednou: vyber osoby a v nabídce otevři „Oblasti“. Zaškrtnutí: jsou v ní všechny, čárka: jen některé nebo jen část. Kliknutí všechny vloží, nebo všechny vyjme.
- Kliknutí platí až po jedné sekundě, nebo když se nabídka zavře. Do té doby ho dalším kliknutím vrátíš.
- Oblast, ve které nic nevidíš, v seznamu není, pokud do ní nepatříš.

AI se ptá pomocí `get_areas_of`, kde něco leží, a mění to pomocí `add_to_area` a `take_out_of_area`: bez `field` pro vše, co je k tomu zapsáno, s `field` pro jeden záznam.

## Kam jdou nové záznamy

Záznam o někom, kdo už je v oblastech, které upravuješ, jde do všech těchto oblastí. Nová vazba jde do oblastí obou stran, a kdo při tom vznikne nově, jde do oblastí druhé strany. Co vytvoříš přímo ze stránky, třeba událost u osoby nebo někoho na fotce, jde do jejích oblastí. Vše ostatní jde do oblastí zaškrtnutých pod „Nové záznamy jdou do“, do jedné nebo několika. Najdeš to v nabídce „Přidat“ a v Nastavení > Oblasti. Bez volby je to Adresář, pokud tam upravuješ, jinak tvá vlastní oblast. Kdo jen čte, zapisuje tedy do vlastní oblasti.

Dokud k něčemu novému není nic zapsáno, ukazuje jeho čtvereček, kam půjdou první záznamy. Tam to jde ještě změnit.
