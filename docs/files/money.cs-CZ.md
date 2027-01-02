---
about: Co se utratilo, kde a kdo nakoupil, přečtené z účtenek, a jak se ceny mění v průběhu let.
words: peníze, výdaje, účtenka, doklad, faktura, nákup, pohyb, položka, cena, inflace, dražší, statistika
tools: set_booking, remove_booking, get_spending, get_prices
see: paper, facts, photos
---
# Peníze

Zobrazení „Peníze“ ukazuje, kolik se kde utratilo a kolik věci stojí. Každý pohyb patří k fotce nebo souboru, většinou k účtence.

## Samo od sebe

Jakmile aplikace přečte text účtenky, hledá v něm částku, datum, obchod, adresu, telefon, e-mail, daňové číslo a jednotlivé položky. Děje se to jen v zařízení. Když [jeden dokument](help:paper) ukazuje více fotek, je to jeden pohyb. Pohyb vznikne, když jde poznat částka i datum. S položkami dostane i kategorii „Purchase“.

- **Kde:** obchod je organizace v adresáři. Když tam ještě není, aplikace ji vytvoří
- **Co:** jmenuje-li se položka jako [věc](help:facts), třeba „Rohlíky“, patří k ní
- Vybereš-li věc ručně, platí to i pro stejně vytištěné položky

## Organizace z účtenek

Adresa, telefon, e-mail a daňové číslo jsou u organizace, ne u pohybu. Když už existuje, aplikace doplní jen to, co chybí. Jiná adresa se přidá jako další pobočka. Na její stránce jsou výdaje se všemi účtenkami.

Co vzniklo automaticky, má fialovou značku a účtenku jako zdroj. „Takhle je to správně“ nebo jakákoli změna značku odebere. Když organizace nesedí, vyber v pohybu jinou: adresa se přesune s ní. Smazanou organizaci aplikace znovu nevytvoří.

## Ručně

V údajích fotky nebo souboru „Upravit pohyb“ nebo „Přidat pohyb“. Je tam i to, kdo nakoupil. Bez účtenky: plus v zobrazení „Peníze“. „Žádný pohyb“ ho odebere a aplikace tam už znovu nečte.

## Výdaje a ceny

„Výdaje“ ukazují součty podle měsíce nebo roku, obchodu a osoby. Klepnutí na sloupec ukáže jen tuto dobu. „Ceny“ ukazují nejnižší, průměrnou a nejvyšší cenu, za kus nebo třeba za kilo. U věci je to i na její stránce, s každým nákupem. [Hledání](help:search) zúží obojí.

## Co nejde

- Účty, převody a zůstatky tu nejsou
- Názvy jsou tak, jak jsou vytištěné, i zkrácené
- Když při čtení něco chybí, je tam „… není v položkách“
- Různé měny se nepřepočítávají
